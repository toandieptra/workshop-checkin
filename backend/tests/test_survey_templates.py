import uuid

import pytest
from fastapi import HTTPException

from app.routers.survey_templates import TemplateStructure, _clean_structure


def _s(groups, items):
    return TemplateStructure.model_validate({"groups": groups, "items": items})


def test_clean_structure_strips_ids_and_unknown_group():
    a, b = str(uuid.uuid4()), str(uuid.uuid4())
    out = _clean_structure(_s(
        [{"id": str(uuid.uuid4()), "key": "g1", "title": " Topping ", "short_title": " ", "tint": "#FFE9EE", "parent_key": None},
         {"key": "g2", "title": "Trân châu", "parent_key": "g1"}],
        [{"id": str(uuid.uuid4()), "item_type": "product", "source_id": a, "group_key": "g2", "display_name": "  "},
         {"item_type": "recipe", "source_id": b, "group_key": "gone", "display_name": "Món A"}]))
    assert out["groups"][0] == {"key": "g1", "parent_key": None, "title": "Topping", "short_title": None, "tint": "#FFE9EE"}
    assert "id" not in out["items"][0] and out["items"][0]["display_name"] is None
    assert out["items"][1]["group_key"] is None and out["items"][1]["display_name"] == "Món A"


def test_clean_structure_rejects_bad_input():
    a = str(uuid.uuid4())
    with pytest.raises(HTTPException):  # 3 cấp
        _clean_structure(_s([{"key": "a", "title": "A"}, {"key": "b", "title": "B", "parent_key": "a"},
                             {"key": "c", "title": "C", "parent_key": "b"}], []))
    with pytest.raises(HTTPException):  # món trùng
        _clean_structure(_s([], [{"item_type": "product", "source_id": a}, {"item_type": "product", "source_id": a}]))
    with pytest.raises(HTTPException):  # khoá nhóm trùng
        _clean_structure(_s([{"key": "a", "title": "A"}, {"key": "a", "title": "B"}], []))
