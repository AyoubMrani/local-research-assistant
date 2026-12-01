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
    archived: bool = False         # hidden from the sidebar / home grid, kept intact
    archived_at: float = 0.0
    created_at: float = Field(default_factory=time.time)
    updated_at: float = Field(default_factory=time.time)


class Source(SQLModel, table=True):
    id: str = Field(default_factory=new_id, primary_key=True)
    project_id: str = Field(index=True)
    kind: str                      # "interview" | "article"
    title: str
    filename: str
    status: str = "queued"         # stored (not transcribed yet) | queued | processing | ready | error
    stage: str = ""
    progress: float = 0.0
    error: str = ""
    duration: float | None = None  # seconds (interviews)
    pages: int | None = None       # articles
    languages: str = ""            # "en,fr"
    speakers_json: str = "{}"      # {"Speaker 1": "Interviewer"}
    num_speakers: int | None = None
    chunks: int = 0
    summary: str = ""              # markdown summary (map-reduce over the whole source)
    summary_status: str = ""       # "" | queued | running | ready | error
    want_summary: bool = False     # summarize automatically once processed
    created_at: float = Field(default_factory=time.time)


class Code(SQLModel, table=True):
    """A theme used for qualitative coding."""
    id: str = Field(default_factory=new_id, primary_key=True)
    project_id: str = Field(index=True)
    name: str
    color: str = "#8b5cf6"
    description: str = ""
    created_at: float = Field(default_factory=time.time)


class Excerpt(SQLModel, table=True):
    """A passage of a source tagged with a theme."""
    id: str = Field(default_factory=new_id, primary_key=True)
    project_id: str = Field(index=True)
    source_id: str = Field(index=True)
    code_id: str = Field(index=True)
    text: str
    speaker: str = ""              # raw label, e.g. "Speaker 2" (display names are applied at read time)
    start: float = -1.0
    end: float = -1.0
    page: int = -1
    note: str = ""
    created_at: float = Field(default_factory=time.time)


class Conversation(SQLModel, table=True):
    id: str = Field(default_factory=new_id, primary_key=True)
    project_id: str = Field(index=True)
    title: str = "New chat"
    created_at: float = Field(default_factory=time.time)
    updated_at: float = Field(default_factory=time.time)


class Message(SQLModel, table=True):
    id: str = Field(default_factory=new_id, primary_key=True)
    project_id: str = Field(index=True)
    conversation_id: str = Field(default="", index=True)
    role: str                      # "user" | "assistant"
    content: str
    sources_json: str = "[]"
    checks_json: str = "{}"        # citation verification results
    created_at: float = Field(default_factory=time.time)


class Note(SQLModel, table=True):
    """A note the user writes (or the assistant generates) inside a project.
    Notes with include_in_chat=True are given to the assistant as extra context."""
    id: str = Field(default_factory=new_id, primary_key=True)
    project_id: str = Field(index=True)
    title: str = "Untitled note"
    body: str = ""                 # markdown; may contain [n] citations for assistant notes
    color: str = "#8b5cf6"
    include_in_chat: bool = False  # feed this note to the assistant on every question
    origin: str = "user"           # user | assistant
    sources_json: str = "[]"       # citation targets for assistant-generated notes
    pinned_at: float = 0.0         # most-recently-touched float for ordering
    created_at: float = Field(default_factory=time.time)
    updated_at: float = Field(default_factory=time.time)


class Memory(SQLModel, table=True):
    id: str = Field(default_factory=new_id, primary_key=True)
    project_id: str = Field(index=True)
    text: str
    kind: str = "fact"             # fact | preference | decision
    pinned: bool = False           # pinned = always given to the assistant
    origin: str = "auto"           # auto (learned from a chat) | user (added by hand)
    conversation_id: str = ""
    vector_json: str = "[]"
    created_at: float = Field(default_factory=time.time)
    updated_at: float = Field(default_factory=time.time)


DATA.mkdir(parents=True, exist_ok=True)
engine = create_engine(f"sqlite:///{DATA / 'app.db'}", connect_args={"check_same_thread": False})


def init_db() -> None:
    SQLModel.metadata.create_all(engine)
    _migrate()


def _migrate() -> None:
    """Small in-place migrations for databases created by older versions."""
    from sqlalchemy import text

    def add_columns(con, table: str, columns: dict[str, str]) -> None:
        have = {r[1] for r in con.execute(text(f"PRAGMA table_info({table})"))}
        for name, ddl in columns.items():
            if name not in have:
                con.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {ddl}"))

    with engine.begin() as con:
        add_columns(con, "project", {
            "archived": "BOOLEAN NOT NULL DEFAULT 0",
            "archived_at": "FLOAT NOT NULL DEFAULT 0",
        })
        add_columns(con, "source", {
            "summary": "VARCHAR NOT NULL DEFAULT ''",
            "summary_status": "VARCHAR NOT NULL DEFAULT ''",
            "want_summary": "BOOLEAN NOT NULL DEFAULT 0",
        })
        cols = {r[1] for r in con.execute(text("PRAGMA table_info(message)"))}
        if "conversation_id" not in cols:
            con.execute(text("ALTER TABLE message ADD COLUMN conversation_id VARCHAR NOT NULL DEFAULT ''"))
            con.execute(text("CREATE INDEX IF NOT EXISTS ix_message_conversation_id ON message (conversation_id)"))
        if "checks_json" not in cols:
            con.execute(text("ALTER TABLE message ADD COLUMN checks_json VARCHAR NOT NULL DEFAULT '{}'"))
        # Older chats had no conversation: gather them into one per project.
        orphans = con.execute(text(
            "SELECT project_id, MIN(created_at), MAX(created_at) FROM message "
            "WHERE conversation_id = '' GROUP BY project_id")).all()
        for pid, first, last in orphans:
            cid = new_id()
            con.execute(text("INSERT INTO conversation (id, project_id, title, created_at, updated_at) "
                             "VALUES (:id, :pid, 'Earlier chat', :c, :u)"),
                        {"id": cid, "pid": pid, "c": first, "u": last})
            con.execute(text("UPDATE message SET conversation_id = :cid "
                             "WHERE project_id = :pid AND conversation_id = ''"), {"cid": cid, "pid": pid})


def session() -> Session:
    return Session(engine, expire_on_commit=False)
