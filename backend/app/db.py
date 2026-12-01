"""SQLite database (one file: data/app.db)."""
import time
import uuid

from sqlmodel import Field, Session, SQLModel, create_engine

from core.config import DATA


def new_id() -> str:
    return uuid.uuid4().hex[:12]


class Project(SQLModel, table=True):
    id: str = Field(default_factory=new_id, primary_key=True)
    name: str
    description: str = ""
    color: str = "violet"          # accent used for the project card
    created_at: float = Field(default_factory=time.time)
    updated_at: float = Field(default_factory=time.time)


class Source(SQLModel, table=True):
    id: str = Field(default_factory=new_id, primary_key=True)
    project_id: str = Field(index=True)
    kind: str                      # "interview" | "article"
    title: str
    filename: str
    status: str = "queued"         # queued | processing | ready | error
    stage: str = ""
    progress: float = 0.0
    error: str = ""
    duration: float | None = None  # seconds (interviews)
    pages: int | None = None       # articles
    languages: str = ""            # "en,fr"
    speakers_json: str = "{}"      # {"Speaker 1": "Interviewer"}
    num_speakers: int | None = None
    chunks: int = 0
    created_at: float = Field(default_factory=time.time)


class Message(SQLModel, table=True):
    id: str = Field(default_factory=new_id, primary_key=True)
    project_id: str = Field(index=True)
    role: str                      # "user" | "assistant"
    content: str
    sources_json: str = "[]"
    created_at: float = Field(default_factory=time.time)


DATA.mkdir(parents=True, exist_ok=True)
engine = create_engine(f"sqlite:///{DATA / 'app.db'}", connect_args={"check_same_thread": False})


def init_db() -> None:
    SQLModel.metadata.create_all(engine)


def session() -> Session:
    return Session(engine, expire_on_commit=False)
