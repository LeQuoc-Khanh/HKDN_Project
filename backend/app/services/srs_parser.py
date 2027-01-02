import base64
import io
import re
import xml.etree.ElementTree as ET
import zipfile
from typing import List

_W_NS = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def _extract_paragraph_text(p_elem: ET.Element) -> str:
    parts: List[str] = []
    for node in p_elem.iter():
        if node.tag == f"{_W_NS}t" and node.text:
            parts.append(node.text)
        elif node.tag == f"{_W_NS}tab":
            parts.append(" ")
        elif node.tag in (f"{_W_NS}br", f"{_W_NS}cr"):
            parts.append("\n")
    text = "".join(parts).strip()
    if not text:
        return ""

    # Detect Word Heading styles to preserve section hierarchy in Markdown
    p_pr = p_elem.find(f"{_W_NS}pPr")
    if p_pr is not None:
        p_style = p_pr.find(f"{_W_NS}pStyle")
        if p_style is not None:
            val = (p_style.attrib.get(f"{_W_NS}val") or "").lower()
            m = re.match(r"heading(\d)", val)
            if m:
                level = min(4, max(1, int(m.group(1))))
                return f"{'#' * level} {text}"
    return text


def _extract_table_lines(tbl_elem: ET.Element) -> List[str]:
    rows_out: List[str] = []
    for tr in tbl_elem.findall(f"{_W_NS}tr"):
        cells: List[str] = []
        for tc in tr.findall(f"{_W_NS}tc"):
            cell_paras = [
                _extract_paragraph_text(p).replace("\n", " ").strip()
                for p in tc.findall(f"{_W_NS}p")
            ]
            cell_text = " ".join(c for c in cell_paras if c).strip()
            cells.append(cell_text)
        if not any(cells):
            continue
        # If first cell looks like a requirement ID (e.g. FR-01, API-01, D01, TX-01), format as bullet for SRS mapper
        first = cells[0].strip()
        if re.match(r"^(?:FR|API|DATA|TX|SCN|OPS|REQ|NFR|D)\-?\d+", first, re.IGNORECASE):
            rest = " — ".join(c for c in cells[1:] if c)
            rows_out.append(f"- **{first}:** {rest}" if rest else f"- **{first}**")
        else:
            rows_out.append(" | ".join(cells))
    return rows_out


def extract_text_from_docx_bytes(raw_bytes: bytes) -> str:
    """Extract structured Markdown/text (paragraphs + tables in document order) from a .docx file."""
    try:
        zf = zipfile.ZipFile(io.BytesIO(raw_bytes))
    except zipfile.BadZipFile as exc:
        raise ValueError("File .docx không hợp lệ hoặc bị hỏng.") from exc

    with zf:
        if "word/document.xml" not in zf.namelist():
            raise ValueError("File .docx không chứa nội dung word/document.xml.")
        xml_bytes = zf.read("word/document.xml")

    root = ET.fromstring(xml_bytes)
    body = root.find(f"{_W_NS}body")
    if body is None:
        return ""

    blocks: List[str] = []
    for child in list(body):
        if child.tag == f"{_W_NS}p":
            txt = _extract_paragraph_text(child)
            if txt:
                blocks.append(txt)
        elif child.tag == f"{_W_NS}tbl":
            tbl_lines = _extract_table_lines(child)
            if tbl_lines:
                blocks.append("\n".join(tbl_lines))

    return "\n\n".join(blocks).strip()


def parse_uploaded_srs_file(filename: str, content_base64: str) -> str:
    """Decode base64 uploaded SRS file (.docx, .md, .txt) into clean UTF-8 text."""
    try:
        raw_bytes = base64.b64decode(content_base64)
    except Exception as exc:
        raise ValueError("Dữ liệu file base64 không hợp lệ.") from exc

    lower_name = (filename or "").lower().strip()
    if lower_name.endswith(".docx"):
        text = extract_text_from_docx_bytes(raw_bytes)
        if not text:
            raise ValueError("Không trích xuất được nội dung văn bản từ file .docx.")
        return text

    if lower_name.endswith(".doc"):
        raise ValueError(
            "Định dạng .doc cũ chưa được hỗ trợ trực tiếp. Hãy mở trong Word và chọn Save As -> .docx."
        )

    for enc in ("utf-8-sig", "utf-8", "cp1258", "latin-1"):
        try:
            return raw_bytes.decode(enc).strip()
        except UnicodeDecodeError:
            continue
    raise ValueError("Không thể giải mã nội dung văn bản của file SRS.")
