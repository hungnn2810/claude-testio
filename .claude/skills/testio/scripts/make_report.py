"""findings.json -> bugs.xlsx, repro.json -> repro.xlsx (saved next to the JSON).
Usage: python make_report.py <findings.json | repro.json>

The user types into the Excel file, so every export first reads the previous one: their
cells are carried over and written back to the JSON, and bug IDs never change.
"""
import json
import os
import re
import shutil
import sys
from datetime import datetime
from pathlib import Path

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

SEVERITY_ORDER = {"Critical": 0, "High": 1, "Medium": 2, "Low": 3}
STATUS = "Chưa thử,Tái hiện được,Không tái hiện,Trùng/Đã biết,Ngoài phạm vi,Đã nộp"
# findings.json keeps the English codes (used for sorting); only the Excel shows Vietnamese.
VI = {
    "Critical": "Nghiêm trọng", "High": "Cao", "Medium": "Trung bình", "Low": "Thấp",
    "Functional": "Chức năng", "Visual": "Giao diện", "Content": "Nội dung",
    "Performance": "Hiệu năng", "Crash": "Sập ứng dụng",
    "Confirmed": "Đã xác nhận", "Unsure": "Chưa chắc",
    "Pass": "Đạt", "Fail": "Không đạt", "Not run": "Chưa chạy",
}
INFO = {"project": "Dự án", "url": "Đường dẫn", "date": "Ngày", "environment": "Môi trường", "notes": "Ghi chú"}


REPRO_STATUS = "Chưa thử,Tái hiện được,Không tái hiện,Bỏ qua,Đã gửi"
REPRO_INFO = {"project": "Dự án", "url": "Đường dẫn", "read_at": "Đọc lúc", "deadline": "Hạn",
              "my_devices": "Thiết bị tái hiện của bạn", "notes": "Ghi chú"}

# Cells kept across exports (filled in by the user or after a submission): JSON field -> column header.
USER_COLUMNS = {
    "bugs": {"status": "Kết quả máy thật", "real_device": "Thiết bị + HĐH + Trình duyệt",
             "my_note": "Ghi chú của bạn", "submitted": "Đã nộp (lúc, link)"},
    "repro_bugs": {"status": "Kết quả của bạn", "tried_device": "Thiết bị đã thử", "my_note": "Ghi chú của bạn",
                   "submitted": "Đã nộp (lúc, link)"},
    "need_you": {"result": "Kết quả của bạn"},
}
DEFAULTS = {"status": "Chưa thử"}
SHEETS = {"bugs": "Lỗi", "repro_bugs": "Chờ tái hiện", "need_you": "Cần bạn làm"}
PREFIX = {"bugs": "B", "repro_bugs": "R"}
# Hidden sheet: what the last export wrote, to tell the user's edits from edits to the JSON.
STATE = "_state"


def vi(value):
    return VI.get(value, value)


def text(value):
    return "" if value is None else str(value).strip()


def read_previous(path):
    """Rows of the last export, the user-column values it wrote, and the highest ID number it used."""
    rows, written, counter = {}, {}, 0
    if not path.exists():
        return rows, written, counter
    book = load_workbook(path)
    for key, title in SHEETS.items():
        if title not in book.sheetnames:
            continue
        values = book[title].iter_rows(values_only=True)
        header = next(values, ())
        rows[key] = [{name: text(v) for name, v in zip(header, row)}
                     for row in values if any(v not in (None, "") for v in row)]
    if STATE in book.sheetnames:
        for key, ref, value in book[STATE].iter_rows(min_row=2, values_only=True):
            if key == "last_id":
                counter = int(value)
            else:
                written[(key, ref or "")] = json.loads(value)
    return rows, written, counter


def reference(key, item):
    if key == "need_you":
        return f"{text(item.get('feature'))}\n{text(item.get('task'))}".strip()
    return item["id"]


def row_reference(key, row):
    if key == "need_you":
        return f"{row.get('Khu vực', '')}\n{row.get('Việc cần làm trên máy thật', '')}".strip()
    return row.get("Mã", "")


def assign_ids(key, items, rows, counter):
    """Keep each bug's ID. A bug without one takes it back from the old Excel (same link or title)."""
    used = set()
    for item in items:
        if item.get("id") in used:
            del item["id"]
        elif item.get("id"):
            used.add(item["id"])
    matchers = [("link", "Link lỗi"), ("title", "Tiêu đề")] if key == "repro_bugs" else [("title", "Tiêu đề")]
    for field, header in matchers:
        for item in items:
            if item.get("id") or not text(item.get(field)):
                continue
            for row in rows:
                if row.get("Mã") and row["Mã"] not in used and row.get(header) == text(item[field]):
                    item["id"] = row["Mã"]
                    used.add(row["Mã"])
                    break
    known = used | {row.get("Mã", "") for row in rows}
    counter = max([counter] + [int(re.sub(r"\D", "", str(i)) or 0) for i in known])
    for item in items:
        if not item.get("id"):
            counter += 1
            item["id"] = f"{PREFIX[key]}{counter:03}"
    return counter


def merge(key, items, rows, written, warnings):
    """Fill the user columns of each item from the JSON, the old Excel cell and the last export."""
    by_ref = {row_reference(key, row): row for row in rows}
    seen = set()
    for item in items:
        ref = reference(key, item)
        seen.add(ref)
        row, last_values = by_ref.get(ref), written.get((key, ref), {})
        for field, header in USER_COLUMNS[key].items():
            default = DEFAULTS.get(field, "")
            new = text(item.get(field)) or default  # blank in JSON means "no opinion"
            if row is None or header not in row:
                item[field] = new
                continue
            last = last_values.get(field, default)
            old = row[header] or default
            json_edit = new != default and new != last
            excel_edit = old != last
            if json_edit and excel_edit and new != old:
                warnings.append(f"{ref} / {header}: Excel ghi '{old}', JSON ghi '{new}'. Đang giữ bản Excel.")
            item[field] = new if json_edit and not excel_edit else old
    for ref, row in by_ref.items():
        filled = [row[h] for f, h in USER_COLUMNS[key].items() if row.get(h) and row[h] != DEFAULTS.get(f, "")]
        if ref not in seen and filled:
            label = ref.replace("\n", ": ")
            warnings.append(f"'{label}' không còn trong JSON nhưng bạn đã điền: {'; '.join(filled)}")


def sheet(book, title, columns, rows):
    ws = book.create_sheet(title)
    ws.append([name for name, _ in columns])
    for row in rows:
        ws.append(row)
    for i, (_, width) in enumerate(columns, 1):
        ws.column_dimensions[get_column_letter(i)].width = width
    for row in ws.iter_rows():
        for cell in row:
            cell.alignment = Alignment(wrap_text=True, vertical="top")
            # Text taken from a website must never run as an Excel formula.
            if isinstance(cell.value, str) and cell.value.startswith("="):
                cell.data_type = "s"
    for cell in ws[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="1F4E78")
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = ws.dimensions
    return ws


def status_dropdown(ws, header, choices):
    if ws.max_row < 2:
        return
    letter = next(cell.column_letter for cell in ws[1] if cell.value == header)
    dropdown = DataValidation(type="list", formula1=f'"{choices}"', allow_blank=True)
    ws.add_data_validation(dropdown)
    dropdown.add(f"{letter}2:{letter}{ws.max_row}")


def build(data):
    book = Workbook()
    book.remove(book.active)
    bugs = sorted(
        data.get("bugs", []),
        key=lambda b: (b.get("confidence") != "Confirmed", SEVERITY_ORDER.get(b.get("severity"), 9)),
    )

    # uTest asks how often a bug happens; Test IO findings have no such field.
    frequency = [("Tần suất", 16)] if any(b.get("frequency") for b in bugs) else []

    ws = sheet(
        book,
        SHEETS["bugs"],
        [("Mã", 7), ("Mức độ", 13), ("Loại lỗi", 12), ("Khu vực", 14), ("Tiêu đề", 42), ("Đường dẫn", 32),
         ("Thấy trên", 16), ("Các bước tái hiện", 55), ("Kết quả mong đợi", 32), ("Kết quả thực tế", 42),
         ("Độ chắc chắn", 13), ("Kết quả máy thật", 18), ("Thiết bị + HĐH + Trình duyệt", 28), ("Ghi chú", 28),
         ("Ghi chú của bạn", 28), ("Đã nộp (lúc, link)", 30)] + frequency,
        [
            [b["id"], vi(b.get("severity")), vi(b.get("type")), b.get("feature"), b["title"], b.get("url"),
             b.get("device"), "\n".join(f"{n}. {s}" for n, s in enumerate(b["steps"], 1)),
             b.get("expected"), b.get("actual"), vi(b.get("confidence")),
             b["status"], b["real_device"], b.get("note", ""), b["my_note"], b["submitted"]]
            + ([b.get("frequency")] if frequency else [])
            for b in bugs
        ],
    )
    status_dropdown(ws, "Kết quả máy thật", STATUS)

    sheet(book, "Đã loại (trùng)", [("Khu vực", 16), ("Lỗi tìm thấy", 55), ("Trùng với lỗi đã có", 55)],
          [[d.get("feature"), d.get("title"), d.get("existing")] for d in data.get("duplicates", [])])
    sheet(book, "Trường hợp test", [("Khu vực", 16), ("Trường hợp", 70), ("Kết quả", 12), ("Ghi chú", 50)],
          [[c.get("feature"), c.get("case"), vi(c.get("result")), c.get("note", "")] for c in data.get("test_cases", [])])
    sheet(book, SHEETS["need_you"],
          [("Khu vực", 16), ("Việc cần làm trên máy thật", 70), ("Vì sao", 45), ("Kết quả của bạn", 24)],
          [[t.get("feature"), t.get("task"), t.get("why"), t["result"]] for t in data.get("need_you", [])])
    sheet(book, "Thông tin", [("Mục", 16), ("Nội dung", 100)],
          [[label, data.get(key, "")] for key, label in INFO.items()])
    return book


def build_repro(data):
    book = Workbook()
    book.remove(book.active)
    match_order = {True: 0, None: 1, False: 2}
    bugs = sorted(
        data["repro_bugs"],
        key=lambda b: (match_order[b.get("match")], SEVERITY_ORDER.get(b.get("severity"), 9)),
    )

    def known(value):
        return "Không ghi" if value in (None, "") else value

    ws = sheet(
        book,
        SHEETS["repro_bugs"],
        [("Mã", 7), ("Khớp máy bạn?", 15), ("Mức độ", 13), ("Loại lỗi", 12), ("Khu vực", 14), ("Tiêu đề", 42),
         ("Link lỗi", 32), ("Thiết bị + HĐH + Trình duyệt yêu cầu", 28), ("Lượt đã có", 11),
         ("Tiền thưởng", 13), ("Hạn", 17), ("Các bước tái hiện", 55), ("Kết quả mong đợi", 32),
         ("Kết quả thực tế", 42), ("Cần chuẩn bị", 28), ("Kết quả của bạn", 18), ("Thiết bị đã thử", 24),
         ("Ghi chú", 28), ("Ghi chú của bạn", 28), ("Đã nộp (lúc, link)", 30)],
        [
            [b["id"], {True: "Có", False: "Không", None: "Chưa rõ"}[b.get("match")],
             known(vi(b.get("severity"))), known(vi(b.get("type"))), known(b.get("feature")), b["title"],
             known(b.get("link")), known(b.get("devices")), known(b.get("repro_count")),
             known(b.get("reward")), known(b.get("deadline")),
             "\n".join(f"{n}. {s}" for n, s in enumerate(b.get("steps", []), 1)),
             b.get("expected"), b.get("actual"), b.get("prepare"),
             b["status"], b["tried_device"], b.get("note", ""), b["my_note"], b["submitted"]]
            for b in bugs
        ],
    )
    status_dropdown(ws, "Kết quả của bạn", REPRO_STATUS)

    sheet(book, "Thông tin", [("Mục", 24), ("Nội dung", 100)],
          [[label, data.get(key, "")] for key, label in REPRO_INFO.items()])
    return book


def add_state(book, data, keys, counter):
    rows = [["last_id", "", counter]]
    for key in keys:
        for item in data.get(key, []):
            values = {field: item[field] for field in USER_COLUMNS[key]}
            rows.append([key, reference(key, item), json.dumps(values, ensure_ascii=False)])
    sheet(book, STATE, [("key", 12), ("ref", 40), ("values", 80)], rows).sheet_state = "hidden"


def main():
    sys.stdout.reconfigure(encoding="utf-8")  # the Windows console default cannot print Vietnamese
    sys.stderr.reconfigure(encoding="utf-8")
    source = Path(sys.argv[1])
    data = json.loads(source.read_text(encoding="utf-8-sig"))
    repro = "repro_bugs" in data
    name = "repro" if repro else "bugs"
    keys = ["repro_bugs"] if repro else ["bugs", "need_you"]
    target = source.with_name(f"{name}.xlsx")

    rows, written, counter = read_previous(target)
    warnings = []
    counter = assign_ids(keys[0], data.get(keys[0], []), rows.get(keys[0], []), counter)
    for key in keys:
        merge(key, data.get(key, []), rows.get(key, []), written, warnings)

    book = build_repro(data) if repro else build(data)
    add_state(book, data, keys, counter)

    backup = None
    if warnings:
        backup = source.with_name(f"{name}-truoc-{datetime.now():%Y%m%d-%H%M%S}.xlsx")
        shutil.copy2(target, backup)
    temp = source.with_name(f"~{name}.tmp.xlsx")
    book.save(temp)
    try:
        os.replace(temp, target)
    except PermissionError:
        temp.unlink()
        if backup:
            backup.unlink()
        sys.exit(f"{target.name} đang mở trong Excel. Lưu, đóng file rồi chạy lại; chưa có gì bị thay đổi.")

    temp_json = source.with_name(f"~{source.name}.tmp")
    temp_json.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(temp_json, source)

    for warning in warnings:
        print(f"CẢNH BÁO: {warning}")
    if backup:
        print(f"Bản Excel cũ được giữ ở: {backup.resolve()}")
    print(target.resolve())


if __name__ == "__main__":
    main()
