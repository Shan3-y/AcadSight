import os
from pathlib import Path


def _load_env() -> None:
    """Read backend/.env (uvicorn does NOT do this by itself)."""
    for path in (Path.cwd() / ".env", Path(__file__).resolve().parent.parent / ".env"):
        if not path.exists():
            continue
        for line in path.read_text(encoding="utf-8-sig").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            value = value.strip()
            if not (value.startswith('"') or value.startswith("'")) and " #" in value:
                value = value.split(" #", 1)[0].strip()
            if not os.environ.get(key.strip()):
                os.environ[key.strip()] = value.strip('"').strip("'")


_load_env()

MODELS_DIR = Path(os.getenv("MODELS_DIR", Path(__file__).resolve().parent.parent / "models"))
SUPABASE_URL = os.getenv("SUPABASE_URL", "").strip().rstrip("/").removesuffix("/rest/v1").rstrip("/")
SERVICE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
CORS_ORIGINS = [o.strip() for o in os.getenv(
    "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
).split(",")]
# Lighter dropout model (0.46 MB) is used when present; set DROPOUT_MODEL_FILE=dropout_model.joblib to use the old 89 MB one.
_LIGHT = "dropout_model_light.joblib"
DROPOUT_FILE = os.getenv("DROPOUT_MODEL_FILE") or (_LIGHT if (MODELS_DIR / _LIGHT).exists() else "dropout_model.joblib")
USING_LIGHT = DROPOUT_FILE == _LIGHT
DROPOUT_METRICS_FILE = "dropout_light_metrics.json" if USING_LIGHT else "model_metrics.json"
MODEL_VERSION = "dropout-hgb-light-v1" if USING_LIGHT else "dropout-rf-cal-v1"
RECENT_WEEKS = 4

# Confirmed by the project owner:
# Gender code: 0 = male, 1 = female (owner-confirmed). The cleaned dataset merged "other" into 0 (66% / 34%).
GENDER_CODE = {"male": 0, "female": 1, "undisclosed": 0}
SES_CODE = {"low": 0, "medium": 1, "high": 2}       # dropout dataset socio_economic_flag 0/1/2


def missing_settings() -> list[str]:
    bad = [n for n, v in (("SUPABASE_URL", SUPABASE_URL), ("SUPABASE_SERVICE_ROLE_KEY", SERVICE_KEY)) if not v]
    if SUPABASE_URL and not SUPABASE_URL.startswith("https://"):
        bad.append("SUPABASE_URL (must start with https://)")
    return bad
