from collections.abc import Callable

from pydantic import BaseModel, Field


class Prediction(BaseModel):
    mineral: str = Field(min_length=1)
    score: float | None = Field(default=None, ge=0, le=1)
    model_version: str = Field(min_length=1)


Predictor = Callable[[bytes], Prediction | None]


def predict(image: bytes) -> Prediction | None:
    """Accept a normalized JPEG. Return None while no model is configured."""
    return None
