# -*- coding: utf-8 -*-
"""
TMS05 Converter (GUI)
แปลงชีท TMS05 -> รายการ In/Store/Store Out/Out/H-T แบบมีหน้าต่างกรอกข้อมูล ไม่ต้องเปิดโค้ด

วิธีแปลงเป็น .exe (บนเครื่อง Windows ที่ลง Python ไว้แล้ว):
    pip install openpyxl pyinstaller
    pyinstaller --onefile --windowed --name TMS05Converter tms_convert_gui.py
ไฟล์ .exe จะอยู่ที่โฟลเดอร์ dist\TMS05Converter.exe
"""
import re
import json
import datetime
import os
import traceback
import tkinter as tk
from tkinter import ttk, filedialog, messagebox

import openpyxl
from openpyxl import Workbook

WEEKDAY_TH = ["จันทร์", "อังคาร", "พุธ", "พฤหัส", "ศุกร์", "เสาร์", "อาทิตย์"]
HOTEL_ROW_OFFSET = 9
DATA_ROW_START_OFFSET = 2
OFFICE_CODE = "RM0108"

SETTINGS_FILE = os.path.join(os.path.expanduser("~"), ".tms_convert_settings.json")

DEFAULT_SETTINGS = {
    "company": "SDO",
    "branch": "KKC",
    "seller_code": "500MS01",
    "seller_name": "",
    "year": "2026",
    "month": "8",
    "sheet_name": "TMS05",
    "office_name": "เข้าออฟฟิต plan order",
    "office_province": "จ.ขอนแก่น",
    "hometown_hotel": "บ้านเมืองขอนแก่น",
    "hotel_map_text": "RM0201=บ้านเมืองขอนแก่น\nRM0204=อุ่นไอรักรีสอร์ท\nRM0206=เดอะรูมรีสอร์ท",
}


# ====================== core logic ======================

def find_store_coords(pikad_ws):
    coords = {}
    r = 2
    while True:
        code = pikad_ws.cell(row=r, column=1).value
        coord = pikad_ws.cell(row=r, column=2).value
        if code is None and pikad_ws.cell(row=r + 1, column=1).value is None:
            break
        if code is not None:
            if coord in (0, "0", None, ""):
                coord = None
            coords[str(code).strip()] = coord
        r += 1
        if r > 5000:
            break
    return coords


def find_hotel_coords(pikad_ws):
    """อ่านพิกัดโรงแรม; รองรับชื่อแบบ 'RMxxxx-ชื่อ' หรือชื่อล้วน
    เก็บ key ทั้งแบบรหัส RM และชื่อล้วน เพื่อ lookup ได้ทั้งสองแบบ"""
    coords = {}
    r = 2
    while True:
        raw = pikad_ws.cell(row=r, column=3).value
        coord = pikad_ws.cell(row=r, column=4).value
        if raw is None and pikad_ws.cell(row=r + 1, column=3).value is None:
            break
        if raw is not None:
            text = str(raw).strip()
            coords[text] = coord
            m = re.match(r"(RM\d+)[-\s]+(.+)", text)
            if m:
                coords[m.group(1)] = coord           # key = รหัส RM
                coords[m.group(2).strip()] = coord   # key = ชื่อล้วน
        r += 1
        if r > 5000:
            break
    return coords


def find_office_coords(pikad_ws):
    """อ่านพิกัดออฟฟิตจาก col5 row2"""
    v = pikad_ws.cell(row=2, column=5).value
    return v if v else None


def find_week_headers(ws):
    """หาแถว header ของแต่ละสัปดาห์
    รองรับกรณีสัปดาห์แรกเริ่มกลางเดือน (day_num อาจไม่อยู่ col1)"""
    headers = []
    for r in range(1, ws.max_row + 1):
        has_day = has_wday = False
        for c in range(1, 29):
            v = ws.cell(row=r, column=c).value
            if isinstance(v, (int, float)) and 1 <= int(v) <= 31:
                has_day = True
            if isinstance(v, str) and v.strip() in WEEKDAY_TH:
                has_wday = True
        if has_day and has_wday:
            headers.append(r)
    return headers


def parse_tms05(ws, start_year, start_month):
    """อ่านข้อมูลจากชีท TMS05; ข้ามอาทิตย์เสมอ"""
    headers = find_week_headers(ws)
    results = []
    current_month = start_month
    current_year = start_year
    prev_day = None

    for header_row in headers:
        # ตรวจแต่ละกลุ่ม 4 คอลัมน์ (จ-อา = col 1,5,9,13,17,21,25)
        for g in range(7):
            col_start = 1 + 4 * g
            day_num = ws.cell(row=header_row, column=col_start).value
            weekday_name = ws.cell(row=header_row, column=col_start + 1).value

            # ต้องมีทั้ง day_num (ตัวเลข 1-31) และชื่อวัน
            if not (isinstance(day_num, (int, float)) and 1 <= int(day_num) <= 31):
                continue
            if not (isinstance(weekday_name, str) and weekday_name.strip() in WEEKDAY_TH):
                continue

            # ข้ามอาทิตย์
            if g == 6:
                continue

            day_num = int(day_num)

            # ตรวจเดือนข้าม
            if prev_day is not None and day_num < prev_day:
                current_month += 1
                if current_month > 12:
                    current_month = 1
                    current_year += 1
            prev_day = day_num

            try:
                the_date = datetime.date(current_year, current_month, day_num)
            except ValueError:
                continue

            # อ่าน entries ร้านค้า (rows offset 2 ถึง 8 จาก header)
            entries = []
            for k in range(DATA_ROW_START_OFFSET, HOTEL_ROW_OFFSET):
                code = ws.cell(row=header_row + k, column=col_start).value
                name = ws.cell(row=header_row + k, column=col_start + 1).value
                if code is None:
                    continue
                code_str = str(code).strip()
                if not code_str:
                    continue
                entries.append((code_str, name))

            # อ่านข้อมูลที่พัก
            hotel_raw = ws.cell(row=header_row + HOTEL_ROW_OFFSET, column=col_start + 1).value

            results.append({
                "date": the_date,
                "weekday": g,
                "entries": entries,
                "hotel_raw": hotel_raw,
            })

    return results


def resolve_hotel(hotel_raw, hotel_coords, hotel_code_map, hometown, warnings):
    """แปลง hotel_raw -> (ชื่อโรงแรม, พิกัด)
    รองรับ: 'พิกัดที่พัก : ชื่อ', 'RMxxxx', ชื่อตรง"""
    if not hotel_raw:
        return hometown, None

    text = str(hotel_raw).strip()

    # รูปแบบ 'พิกัดที่พัก : ชื่อ'
    pm = re.match(r"พิกัดที่พัก\s*:\s*(.+)", text)
    if pm:
        name = pm.group(1).strip()
        loc = hotel_coords.get(name)
        return name, loc

    # รูปแบบ RMxxxx
    m = re.match(r"(RM\d+)", text, re.IGNORECASE)
    if m:
        code = m.group(1).upper()
        # แปลงผ่าน hotel_code_map ที่ user กรอก (RMxxxx=ชื่อ)
        mapped = hotel_code_map.get(code)
        if mapped:
            return mapped, hotel_coords.get(mapped)
        # ลอง lookup ตรงจากชีทพิกัด
        if code in hotel_coords:
            return code, hotel_coords[code]
        warnings.append(f"ไม่พบรหัสโรงแรม {code} ในตาราง (ข้อความดิบ: '{text}')")

    # ชื่อตรง
    return text, hotel_coords.get(text)


def build_rows(day_infos, store_coords, hotel_coords, office_coords, cfg, warnings):
    rows = []
    header = ["company", "Branch", "SellerCode", "SellerName", "Type", "Date",
              "Routeno.", "Customername", "Province", "location"]
    rows.append(header)

    co, br, sc, sn = cfg["company"], cfg["branch"], cfg["seller_code"], cfg["seller_name"]
    oname, oprov = cfg["office_name"], cfg["office_province"]
    hometown = cfg["hometown_hotel"]
    hotel_code_map = cfg["hotel_code_map"]
    hometown_coord = hotel_coords.get(hometown)

    for info in day_infos:
        d = info["date"]
        dstr = d.strftime("%d/%m/%Y")
        dd = d.strftime("%d")
        entries = info["entries"]

        # ---- เช็คว่ามีร้านค้าจริงหรือไม่ (ไม่นับรหัส RM) ----
        real_stores = [(c, n) for c, n in entries if not str(c).upper().startswith("RM")]
        if not real_stores:
            # ไม่มีร้านค้า -> ข้ามวันนี้ทั้งหมด (ทุกวัน รวมเสาร์)
            continue

        # ---- In ----
        rows.append([co, br, sc, sn, "In", d,
                     f"In-{sc}-{dstr}", "ลงเวลาเข้างาน", "", ""])

        # ---- Store / OFC ----
        work = list(entries)
        # ถ้า entry แรกเป็น RM -> เพิ่ม OFC ก่อนแล้วข้ามไป
        if work and str(work[0][0]).upper().startswith("RM"):
            rows.append([co, br, sc, sn, "OFC", d,
                         OFFICE_CODE, oname, oprov, office_coords])
            work = work[1:]

        for code, name in work:
            if str(code).upper().startswith("RM"):
                rows.append([co, br, sc, sn, "OFC", d,
                             OFFICE_CODE, oname, oprov, office_coords])
                continue
            disp = name if name else ""
            loc = store_coords.get(str(code).strip())
            if loc is None:
                warnings.append(f"ไม่พบพิกัดร้านรหัส {code} ({disp}) วันที่ {dstr}")
            rows.append([co, br, sc, sn, "Store", d, f"{code}-{sc}", disp, "", loc])
            out_text = f"ออกจากร้านค้า-{dd}/-{sc}- {disp}"
            rows.append([co, br, sc, sn, "Store Out", d,
                         f"Store Out-{out_text}", out_text, "", loc])

        # ---- Out ----
        rows.append([co, br, sc, sn, "Out", d,
                     f"Out-{sc}-{dstr}", "ลงเวลาเลิกงาน", "", ""])

        # ---- H/T ----
        h_name, h_loc = resolve_hotel(info["hotel_raw"], hotel_coords, hotel_code_map,
                                       hometown, warnings)
        if not h_name:
            h_name = hometown
        if h_loc is None:
            h_loc = hometown_coord
            if h_name != hometown:
                warnings.append(f"ไม่พบพิกัดโรงแรม '{h_name}' วันที่ {dstr} -> ใช้บ้าน")
        rows.append([co, br, sc, sn, "H/T", d,
                     f"H/T-{sc}-{dstr}", h_name, "", h_loc])

    return rows


def find_sheet(wb, preferred_name):
    if preferred_name in wb.sheetnames:
        return preferred_name
    for name in wb.sheetnames:
        if "TMS05" in name.upper().replace(" ", ""):
            return name
    return None


def find_pikad_sheet(wb):
    if "พิกัด" in wb.sheetnames:
        return "พิกัด"
    for name in wb.sheetnames:
        if "พิกัด" in name:
            return name
    return None


def run_conversion(in_path, out_path, cfg, warnings):
    wb = openpyxl.load_workbook(in_path, data_only=True)
    sheet_name = find_sheet(wb, cfg["sheet_name"])
    if sheet_name is None:
        raise ValueError(f"ไม่พบชีทข้อมูล TMS05 ในไฟล์ (มีชีท: {', '.join(wb.sheetnames)})")
    pikad_name = find_pikad_sheet(wb)
    if pikad_name is None:
        raise ValueError(f"ไม่พบชีท 'พิกัด' ในไฟล์ (มีชีท: {', '.join(wb.sheetnames)})")

    ws = wb[sheet_name]
    pikad_ws = wb[pikad_name]

    store_coords = find_store_coords(pikad_ws)
    hotel_coords = find_hotel_coords(pikad_ws)
    office_coords = find_office_coords(pikad_ws)

    year = int(cfg["year"])
    month = int(cfg["month"])

    day_infos = parse_tms05(ws, year, month)
    day_infos = [d for d in day_infos if d["date"].year == year and d["date"].month == month]

    rows = build_rows(day_infos, store_coords, hotel_coords, office_coords, cfg, warnings)

    out_wb = Workbook()
    out_ws = out_wb.active
    out_ws.title = "TMS05_output"
    for row in rows:
        out_ws.append(row)
    for r in range(2, out_ws.max_row + 1):
        cell = out_ws.cell(row=r, column=6)
        if isinstance(cell.value, datetime.date):
            cell.number_format = "DD/MM/YYYY"
    out_wb.save(out_path)
    return len(rows) - 1, sheet_name, pikad_name


def parse_hotel_map_text(text):
    mapping = {}
    for line in text.splitlines():
        line = line.strip()
        if not line or "=" not in line:
            continue
        code, name = line.split("=", 1)
        code = code.strip().upper()
        name = name.strip()
        if code and name:
            mapping[code] = name
    return mapping


# ====================== GUI ======================

class App(tk.Tk):
    def __init__(self):
        super().__init__()
        self.title("TMS05 Converter")
        self.geometry("660x800")
        self.resizable(False, False)

        self.settings = self.load_settings()
        self.in_path_var = tk.StringVar()
        self.out_path_var = tk.StringVar()

        pad = {"padx": 10, "pady": 4}
        row = 0

        # ---- 1: ไฟล์ input ----
        tk.Label(self, text="1) เลือกไฟล์ TMS05 (.xlsx)",
                 font=("", 10, "bold")).grid(row=row, column=0, columnspan=3, sticky="w", **pad)
        row += 1
        tk.Entry(self, textvariable=self.in_path_var, width=60).grid(
            row=row, column=0, columnspan=2, sticky="w", **pad)
        tk.Button(self, text="เลือกไฟล์...", command=self.pick_input).grid(
            row=row, column=2, **pad)
        row += 1

        tk.Label(self, text="ชื่อชีทข้อมูล (ปกติไม่ต้องแก้)").grid(
            row=row, column=0, sticky="w", **pad)
        self.sheet_var = tk.StringVar(value=self.settings["sheet_name"])
        tk.Entry(self, textvariable=self.sheet_var, width=30).grid(
            row=row, column=1, sticky="w", **pad)
        row += 1

        ttk.Separator(self, orient="horizontal").grid(
            row=row, column=0, columnspan=3, sticky="ew", pady=8)
        row += 1

        # ---- 2: ข้อมูลพนักงาน ----
        tk.Label(self, text="2) ข้อมูลพนักงานขาย",
                 font=("", 10, "bold")).grid(row=row, column=0, columnspan=3, sticky="w", **pad)
        row += 1

        self.company_var     = tk.StringVar(value=self.settings["company"])
        self.branch_var      = tk.StringVar(value=self.settings["branch"])
        self.seller_code_var = tk.StringVar(value=self.settings["seller_code"])
        self.seller_name_var = tk.StringVar(value=self.settings["seller_name"])
        self.year_var        = tk.StringVar(value=self.settings["year"])
        self.month_var       = tk.StringVar(value=self.settings["month"])

        for label, var in [
            ("บริษัท (Company)",         self.company_var),
            ("สาขา (Branch)",             self.branch_var),
            ("รหัสพนักงาน (SellerCode)",  self.seller_code_var),
            ("ชื่อพนักงาน (SellerName)",  self.seller_name_var),
            ("ปี (ค.ศ.)",                 self.year_var),
            ("เดือน (1-12)",              self.month_var),
        ]:
            tk.Label(self, text=label).grid(row=row, column=0, sticky="w", **pad)
            tk.Entry(self, textvariable=var, width=35).grid(
                row=row, column=1, columnspan=2, sticky="w", **pad)
            row += 1

        ttk.Separator(self, orient="horizontal").grid(
            row=row, column=0, columnspan=3, sticky="ew", pady=8)
        row += 1

        # ---- 3: ออฟฟิต ----
        tk.Label(self, text="3) ข้อมูลออฟฟิต",
                 font=("", 10, "bold")).grid(row=row, column=0, columnspan=3, sticky="w", **pad)
        row += 1

        self.office_name_var = tk.StringVar(
            value=self.settings.get("office_name", DEFAULT_SETTINGS["office_name"]))
        self.office_province_var = tk.StringVar(
            value=self.settings.get("office_province", DEFAULT_SETTINGS["office_province"]))

        tk.Label(self, text="ชื่อออฟฟิต").grid(row=row, column=0, sticky="w", **pad)
        tk.Entry(self, textvariable=self.office_name_var, width=42).grid(
            row=row, column=1, columnspan=2, sticky="w", **pad)
        row += 1

        tk.Label(self, text="จังหวัดออฟฟิต").grid(row=row, column=0, sticky="w", **pad)
        tk.Entry(self, textvariable=self.office_province_var, width=25).grid(
            row=row, column=1, sticky="w", **pad)
        row += 1

        ttk.Separator(self, orient="horizontal").grid(
            row=row, column=0, columnspan=3, sticky="ew", pady=8)
        row += 1

        # ---- 4: โรงแรม ----
        tk.Label(self, text="4) ตารางรหัสโรงแรม (RMxxxx=ชื่อในชีทพิกัด) บรรทัดละ 1 รายการ",
                 font=("", 10, "bold")).grid(row=row, column=0, columnspan=3, sticky="w", **pad)
        row += 1
        self.hotel_map_box = tk.Text(self, width=70, height=5)
        self.hotel_map_box.insert("1.0", self.settings["hotel_map_text"])
        self.hotel_map_box.grid(row=row, column=0, columnspan=3, sticky="w", padx=10)
        row += 1

        tk.Label(self, text="ชื่อโรงแรม/บ้านประจำ (ใช้ตอน H/T ไม่มีข้อมูล)").grid(
            row=row, column=0, sticky="w", **pad)
        self.hometown_var = tk.StringVar(value=self.settings["hometown_hotel"])
        tk.Entry(self, textvariable=self.hometown_var, width=32).grid(
            row=row, column=1, sticky="w", **pad)
        row += 1

        ttk.Separator(self, orient="horizontal").grid(
            row=row, column=0, columnspan=3, sticky="ew", pady=8)
        row += 1

        # ---- 5: output ----
        tk.Label(self, text="5) ไฟล์ผลลัพธ์",
                 font=("", 10, "bold")).grid(row=row, column=0, columnspan=3, sticky="w", **pad)
        row += 1
        tk.Entry(self, textvariable=self.out_path_var, width=60).grid(
            row=row, column=0, columnspan=2, sticky="w", **pad)
        tk.Button(self, text="บันทึกเป็น...", command=self.pick_output).grid(
            row=row, column=2, **pad)
        row += 1

        tk.Button(self, text="แปลงไฟล์", command=self.on_run,
                  bg="#4CAF50", fg="white", font=("", 11, "bold"), height=2).grid(
            row=row, column=0, columnspan=3, sticky="ew", padx=10, pady=12)
        row += 1

        self.status_box = tk.Text(self, width=76, height=7,
                                   state="disabled", bg="#f0f0f0")
        self.status_box.grid(row=row, column=0, columnspan=3, padx=10, pady=4)

    def log(self, msg):
        self.status_box.config(state="normal")
        self.status_box.insert("end", msg + "\n")
        self.status_box.see("end")
        self.status_box.config(state="disabled")

    def pick_input(self):
        path = filedialog.askopenfilename(
            title="เลือกไฟล์ TMS05", filetypes=[("Excel files", "*.xlsx")])
        if path:
            self.in_path_var.set(path)
            if not self.out_path_var.get():
                base = os.path.splitext(path)[0]
                self.out_path_var.set(base + "_output.xlsx")

    def pick_output(self):
        path = filedialog.asksaveasfilename(
            title="บันทึกผลลัพธ์เป็น", defaultextension=".xlsx",
            filetypes=[("Excel files", "*.xlsx")])
        if path:
            self.out_path_var.set(path)

    def load_settings(self):
        if os.path.exists(SETTINGS_FILE):
            try:
                with open(SETTINGS_FILE, "r", encoding="utf-8") as f:
                    data = json.load(f)
                merged = dict(DEFAULT_SETTINGS)
                merged.update(data)
                return merged
            except Exception:
                pass
        return dict(DEFAULT_SETTINGS)

    def save_settings(self, cfg_raw):
        try:
            with open(SETTINGS_FILE, "w", encoding="utf-8") as f:
                json.dump(cfg_raw, f, ensure_ascii=False, indent=2)
        except Exception:
            pass

    def on_run(self):
        self.status_box.config(state="normal")
        self.status_box.delete("1.0", "end")
        self.status_box.config(state="disabled")

        in_path = self.in_path_var.get().strip()
        out_path = self.out_path_var.get().strip()
        if not in_path or not os.path.exists(in_path):
            messagebox.showerror("ผิดพลาด", "กรุณาเลือกไฟล์ TMS05 ที่มีอยู่จริง")
            return
        if not out_path:
            messagebox.showerror("ผิดพลาด", "กรุณาระบุที่บันทึกไฟล์ผลลัพธ์")
            return
        try:
            year = int(self.year_var.get())
            month = int(self.month_var.get())
        except ValueError:
            messagebox.showerror("ผิดพลาด", "ปีและเดือนต้องเป็นตัวเลข")
            return

        cfg_raw = {
            "company":          self.company_var.get().strip(),
            "branch":           self.branch_var.get().strip(),
            "seller_code":      self.seller_code_var.get().strip(),
            "seller_name":      self.seller_name_var.get().strip(),
            "year":             str(year),
            "month":            str(month),
            "sheet_name":       self.sheet_var.get().strip() or "TMS05",
            "office_name":      self.office_name_var.get().strip(),
            "office_province":  self.office_province_var.get().strip(),
            "hometown_hotel":   self.hometown_var.get().strip(),
            "hotel_map_text":   self.hotel_map_box.get("1.0", "end").strip(),
        }
        self.save_settings(cfg_raw)

        cfg = dict(cfg_raw)
        cfg["hotel_code_map"] = parse_hotel_map_text(cfg_raw["hotel_map_text"])

        warnings = []
        try:
            n_rows, sheet_used, pikad_used = run_conversion(in_path, out_path, cfg, warnings)
        except Exception as e:
            self.log("เกิดข้อผิดพลาด:")
            self.log(str(e))
            self.log(traceback.format_exc())
            messagebox.showerror("แปลงไฟล์ไม่สำเร็จ", str(e))
            return

        self.log(f"ใช้ชีทข้อมูล: {sheet_used}")
        self.log(f"ใช้ชีทพิกัด: {pikad_used}")
        self.log(f"สำเร็จ! เขียน {n_rows} แถว ไปที่:\n{out_path}")
        if warnings:
            self.log("\n[คำเตือน]")
            for w in warnings:
                self.log("- " + w)
        messagebox.showinfo(
            "เสร็จแล้ว",
            f"แปลงไฟล์สำเร็จ {n_rows} แถว\nบันทึกที่:\n{out_path}"
            + ("\n\n(มีคำเตือนบางรายการ ดูรายละเอียดในหน้าต่างหลัก)" if warnings else ""))


if __name__ == "__main__":
    app = App()
    app.mainloop()