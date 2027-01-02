import re
from pathlib import Path
from typing import Dict, List, Optional

SKILLS_DIR = Path(__file__).resolve().parent

_FRONTMATTER_RE = re.compile(r"^---\s*\n(.*?)\n---\s*\n(.*)$", re.DOTALL)


def _parse_frontmatter(raw_text: str) -> tuple[Dict[str, str], str]:
    match = _FRONTMATTER_RE.match(raw_text.strip())
    if not match:
        return {}, raw_text.strip()
    meta_block, body = match.group(1), match.group(2).strip()
    meta: Dict[str, str] = {}
    for line in meta_block.splitlines():
        if ":" in line:
            k, v = line.split(":", 1)
            meta[k.strip()] = v.strip().strip('"').strip("'")
    return meta, body


def load_skill(skill_name: str) -> Dict[str, str]:
    """Load a role SKILL.md by directory name (e.g. 'qa-senior-reviewer')."""
    skill_path = SKILLS_DIR / skill_name / "SKILL.md"
    if not skill_path.exists():
        raise FileNotFoundError(f"Không tìm thấy skill '{skill_name}' tại {skill_path}")
    raw = skill_path.read_text(encoding="utf-8")
    meta, body = _parse_frontmatter(raw)
    return {
        "name": meta.get("name", skill_name),
        "role": meta.get("role", skill_name),
        "description": meta.get("description", ""),
        "path": str(skill_path),
        "instructions": body,
    }


def load_skill_prompt(skill_name: str, fallback: str = "") -> str:
    """Return the SKILL.md body instructions to inject as AI system_instruction."""
    try:
        return load_skill(skill_name)["instructions"]
    except FileNotFoundError:
        return fallback


def list_skills() -> List[Dict[str, str]]:
    """List all configured AI role SKILL.md definitions."""
    items: List[Dict[str, str]] = []
    if not SKILLS_DIR.exists():
        return items
    for child in sorted(SKILLS_DIR.iterdir()):
        skill_md = child / "SKILL.md"
        if child.is_dir() and skill_md.exists():
            info = load_skill(child.name)
            items.append(
                {
                    "name": info["name"],
                    "role": info["role"],
                    "description": info["description"],
                    "file": f"backend/app/skills/{child.name}/SKILL.md",
                }
            )
    return items
