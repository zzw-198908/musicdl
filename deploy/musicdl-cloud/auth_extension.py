import hashlib
import hmac
import os
import re
import secrets
import sqlite3
import time

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel


SESSION_COOKIE = "musicdl_session"
SESSION_TTL = 60 * 60 * 24 * 7
USERNAME_RE = re.compile(r"^[A-Za-z0-9_\-\u4e00-\u9fff]{3,32}$")


class Credentials(BaseModel):
    username: str
    password: str


def db_path():
    work_dir = os.environ.get("MUSICDL_WORK_DIR", "/data/musicdl")
    os.makedirs(work_dir, exist_ok=True)
    return os.path.join(work_dir, "users.db")


def connect():
    conn = sqlite3.connect(db_path(), timeout=10)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    with connect() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE COLLATE NOCASE,
                password_hash TEXT NOT NULL,
                created_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS sessions (
                token_hash TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                expires_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_sessions_expiry
                ON sessions(expires_at);
            """
        )


def hash_password(password):
    salt = os.urandom(16)
    digest = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=2**14,
        r=8,
        p=1,
        dklen=32,
    )
    return f"scrypt$16384$8$1${salt.hex()}${digest.hex()}"


def verify_password(password, encoded):
    try:
        algorithm, n, r, p, salt_hex, digest_hex = encoded.split("$", 5)
        if algorithm != "scrypt":
            return False
        candidate = hashlib.scrypt(
            password.encode("utf-8"),
            salt=bytes.fromhex(salt_hex),
            n=int(n),
            r=int(r),
            p=int(p),
            dklen=32,
        )
        return hmac.compare_digest(candidate.hex(), digest_hex)
    except (TypeError, ValueError):
        return False


def token_hash(token):
    return hashlib.sha256(token.encode("ascii")).hexdigest()


def create_session(user_id):
    token = secrets.token_urlsafe(32)
    expires_at = int(time.time()) + SESSION_TTL
    with connect() as conn:
        conn.execute(
            "DELETE FROM sessions WHERE expires_at <= ?",
            (int(time.time()),),
        )
        conn.execute(
            "INSERT INTO sessions(token_hash, user_id, expires_at) VALUES (?, ?, ?)",
            (token_hash(token), user_id, expires_at),
        )
    return token


def session_user(request):
    token = request.cookies.get(SESSION_COOKIE, "")
    if not token:
        return None
    with connect() as conn:
        row = conn.execute(
            """
            SELECT users.id, users.username
            FROM sessions
            JOIN users ON users.id = sessions.user_id
            WHERE sessions.token_hash = ? AND sessions.expires_at > ?
            """,
            (token_hash(token), int(time.time())),
        ).fetchone()
    return dict(row) if row else None


def set_session_cookie(response, token, request):
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=SESSION_TTL,
        httponly=True,
        samesite="lax",
        secure=request.url.scheme == "https",
        path="/",
    )


def normalize_credentials(payload):
    username = (payload.username or "").strip()
    password = payload.password or ""
    if not USERNAME_RE.fullmatch(username):
        raise HTTPException(
            status_code=400,
            detail="账号需为 3-32 位中文、字母、数字、下划线或短横线",
        )
    if len(password) < 6:
        raise HTTPException(status_code=400, detail="密码至少需要 6 位")
    if len(password) > 128:
        raise HTTPException(status_code=400, detail="密码过长")
    return username, password


def install_auth(app):
    init_db()
    router = APIRouter(prefix="/api/auth", tags=["auth"])

    @router.post("/register")
    def register(payload: Credentials, request: Request, response: Response):
        username, password = normalize_credentials(payload)
        try:
            with connect() as conn:
                cursor = conn.execute(
                    "INSERT INTO users(username, password_hash, created_at) VALUES (?, ?, ?)",
                    (username, hash_password(password), int(time.time())),
                )
                user_id = cursor.lastrowid
        except sqlite3.IntegrityError:
            raise HTTPException(status_code=409, detail="该账号已存在")
        token = create_session(user_id)
        set_session_cookie(response, token, request)
        return {"ok": True, "user": {"id": user_id, "username": username}}

    @router.post("/login")
    def login(payload: Credentials, request: Request, response: Response):
        username = (payload.username or "").strip()
        password = payload.password or ""
        with connect() as conn:
            row = conn.execute(
                "SELECT id, username, password_hash FROM users WHERE username = ?",
                (username,),
            ).fetchone()
        if not row or not verify_password(password, row["password_hash"]):
            raise HTTPException(status_code=401, detail="账号或密码不正确")
        token = create_session(row["id"])
        set_session_cookie(response, token, request)
        return {"ok": True, "user": {"id": row["id"], "username": row["username"]}}

    @router.get("/me")
    def me(request: Request):
        user = session_user(request)
        if not user:
            raise HTTPException(status_code=401, detail="请先登录")
        return {"ok": True, "user": user}

    @router.post("/logout")
    def logout(request: Request, response: Response):
        token = request.cookies.get(SESSION_COOKIE, "")
        if token:
            with connect() as conn:
                conn.execute(
                    "DELETE FROM sessions WHERE token_hash = ?",
                    (token_hash(token),),
                )
        response.delete_cookie(SESSION_COOKIE, path="/")
        return {"ok": True}

    @app.middleware("http")
    async def inject_api_auth(request, call_next):
        if request.url.path.startswith("/api/") and not request.url.path.startswith("/api/auth/"):
            if session_user(request):
                headers = [
                    (key, value)
                    for key, value in request.scope.get("headers", [])
                    if key.lower() != b"x-api-key"
                ]
                token = (os.environ.get("MUSICDL_API_TOKEN") or "").encode("utf-8")
                headers.append((b"x-api-key", token))
                request.scope["headers"] = headers
        return await call_next(request)

    app.include_router(router)
