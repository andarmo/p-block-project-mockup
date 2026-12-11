"""Build data.js for Prototype 5 from the AirGradient export of 3–10 Dec 2026 (1-minute readings).

Levels 7–8: REAL readings of the deployed monitors, as 10-minute means (level 8 from 3 Dec, level 7 from
its installation on 9 Dec; "since" marks the first slot with data). Short gaps (up to 20 min) are filled;
longer gaps stay empty and show as offline.
Levels 1–6 and 9: fictitious monitors in assumed rooms, SIMULATED with a weekday occupancy pattern on top of
a real background level (weekends unoccupied). Monitor 1–3 (lab test devices) and A45 (no room) are excluded.
The previous 2-day version is kept as build_data_2day.py.

Usage: python build_data.py <path-to-csv> <output data.js>
"""
import json
import math
import random
import sys

import pandas as pd

SLOT_MINUTES = 10
GRID_START = "2026-12-03 00:00"
GRID_END = "2026-12-10 23:50"
NOW_INDEX = None  # set in main(): the last slot where nearly every real monitor has reported
TEST_DEVICES = {"monitor 1", "monitor 2", "monitor 3"}

# Crop box of each level plan in the 2296-px-wide preview of the PDF render
# (matches the crop used to make assets/levels/level-N.png).
CROPS = {1: (640, 210, 2060, 1445), 2: (535, 205, 2060, 1445), 3: (600, 455, 2060, 1560),
         4: (735, 160, 2060, 1500), 5: (795, 105, 2060, 1560), 6: (795, 110, 2060, 1555),
         7: (795, 240, 2060, 1420), 8: (795, 360, 2060, 1305), 9: (665, 440, 2060, 1220)}

# (level, room, use, monitor kind, x, y in preview px, baseline monitor id or None for its own data)
# kind: A = CO2 only, B = CO2 + PM2.5, C = CO2 + PM2.5 + CO.
# Levels 7-8: real monitor ids and rooms from QUT_AirGradient_Device_deploy_List_9Dec2026.xlsx; x, y = room label
# position in the PDF plan; space use is assumed. Level 7 was deployed on 9 Dec 2026.
# A45-5124 has data in the 5-6 Dec export but no room in the list, so it is left off the plan.
MONITORS = [
    (8, "P803", "Open-plan office", "B3-b2ac", 940, 1114, "open_kitchen"),
    (8, "P801", "Open-plan office", "B4-6160", 1085, 481, "open"),
    (8, "P843", "Office", "A1-702c", 866, 992, "office"),
    (8, "P842", "Office", "A2-07dc", 919, 992, "office"),
    (8, "P841", "Office", "A3-8fb4", 972, 992, "office"),
    (8, "P840", "Office", "A4-a75c", 1025, 992, "office"),
    (8, "P839", "Office", "A5-791c", 1078, 992, "office"),
    (8, "P837", "Meeting room", "A6-b994", 1135, 983, "meeting"),
    (8, "P832", "Meeting room", "A7-1028", 1548, 983, "meeting"),
    (8, "P831", "Office", "A8-2a78", 1607, 992, "office"),
    (8, "P830", "Office", "A9-9ce4", 1660, 992, "office"),
    (8, "P829", "Office", "A10-12c0", 1713, 992, "office"),
    (8, "P828", "Office", "A11-6e14", 1766, 992, "office"),
    (8, "P827", "Office", "A12-1084", 1819, 992, "office"),
    (8, "P826", "Office", "A13-0274", 1886, 1009, "office"),
    (8, "P825", "Office", "A14-f620", 1886, 957, "office"),
    (7, "P701", "Open-plan office", "B5-2c00", 1422, 553, "open"),
    (7, "P703", "Open-plan office", "B6-4b6c", 1342, 1201, "open"),
    (7, "P702B", "Office", "A15-191c", 1977, 1261, "office"),
    (7, "P706", "Office", "A16-5e3c", 865, 663, "office"),
    (7, "P707", "Office", "A17-05fc", 919, 663, "office"),
    (7, "P710", "Office", "A20-f750", 1087, 658, "office"),
    (7, "P716", "Office", "A21-e678", 1607, 663, "office"),
    (7, "P717", "Office", "A22-d0b0", 1660, 663, "office"),
    (7, "P719", "Office", "A24-ff60", 1766, 663, "office"),
    (7, "P721", "Office", "A27-87d4", 1886, 664, "office"),
    (7, "P724", "Office", "A28-0cd4", 1857, 877, "office"),
    (7, "P725", "Office", "A29-4c74", 1886, 1074, "office"),
    (7, "P726", "Office", "A30-01ec", 1886, 1126, "office"),
    (7, "P729", "Office", "A33-77c4", 1713, 1109, "office"),
    (7, "P730", "Office", "A34-258c", 1660, 1109, "office"),
    (7, "P731", "Office", "A35-d07c", 1607, 1109, "office"),
    (7, "P732", "Meeting room", "A36-2584", 1548, 1100, "meeting"),
    (7, "P737", "Meeting room", "A37-0d74", 1135, 1100, "meeting"),
    (7, "P739", "Office", "A38-f818", 1078, 1109, "office"),
    (7, "P742", "Office", "A41-1958", 919, 1109, "office"),
    (6, "636", "Meeting room", "A", 890, 750, "meeting"),
    (6, "638", "Meeting room", "A", 1055, 720, "meeting"),
    (6, "602", "Open-plan office", "A", 1335, 750, "open"),
    (6, "605", "Open-plan office", "B", 1600, 750, "open"),
    (6, "624", "Meeting room", "A", 1280, 1285, "meeting"),
    (6, "629", "Office", "A", 1025, 1375, "office"),
    (6, "614", "Office", "A", 1925, 745, "office"),
    (5, "514", "Lecture theatre", "B", 1115, 335, "lecture"),
    (5, "512", "Lecture theatre", "A", 1045, 745, "lecture"),
    (5, "506", "Teaching room", "A", 975, 1295, "meeting"),
    (5, "502", "Study space", "A", 1790, 795, "open"),
    (5, "504", "Teaching room", "A", 1540, 1415, "meeting"),
    (4, "421", "Lecture theatre", "B", 1025, 365, "lecture"),
    (4, "419", "Teaching room", "A", 945, 755, "meeting"),
    (4, "413", "Teaching room", "A", 895, 1255, "meeting"),
    (4, "410", "Lecture theatre", "A", 1220, 1335, "lecture"),
    (4, "403", "Study space", "A", 1250, 1075, "open"),
    (3, "306", "Laboratory", "B", 890, 1395, "open"),
    (3, "301", "Laboratory", "A", 1160, 745, "open"),
    (3, "323", "Meeting room", "A", 1300, 850, "meeting"),
    (3, "399A", "Laboratory", "A", 815, 980, "open"),
    (3, "333", "Office", "A", 1140, 1190, "office"),
    (2, "202", "Foyer", "C", 1170, 1125, "foyer"),
    (2, "201", "Exhibition hall", "A", 1720, 905, "lecture"),
    (2, "202F", "Study space", "A", 1175, 1315, "open"),
    (2, "230", "Meeting room", "A", 1250, 580, "meeting"),
    (2, "228", "Meeting room", "A", 1075, 585, "meeting"),
    (2, "208", "Laboratory", "A", 705, 895, "open"),
    (1, "100A (north)", "Car park", "C", 1180, 645, "carpark"),
    (1, "100A (south)", "Car park", "C", 1180, 1205, "carpark"),
    (1, "100", "Lift lobby", "A", 1460, 930, "foyer"),
    # Level 9 is mostly plant; 901, 910 and 911 are the only rooms people use (added 11 Dec 2026, uses assumed).
    # Kept last so the simulated data of the monitors above does not change.
    (9, "901", "Meeting room", "B", 1112, 765, "meeting"),
    (9, "910", "Workshop", "A", 1535, 832, "office"),
    (9, "911", "Control room", "A", 1583, 542, "office"),
]

# Fictitious monitors shown as offline at NOW_INDEX (no data for the last ~2 hours). Real monitors show their real state.
OFFLINE = {(5, "504"), (3, "333")}

CO2_PEAK_RISE = {"office": (150, 300), "open": (250, 420), "open_kitchen": (300, 420), "meeting": (400, 620),
                 "lecture": (420, 680), "foyer": (120, 220), "carpark": (40, 90)}

CSV_COLUMNS = {"CO2 (ppm) raw": "co2", "PM2.5 (μg/m³) raw": "pm25", "Temperature (°C) raw": "temp", "Humidity (%) raw": "rh"}


def load_measured(csv_path):
    """Return the time grid and {monitor_id: DataFrame of 10-min means on the grid}."""
    frame = pd.read_csv(csv_path)
    frame = frame[~frame["Location Name"].isin(TEST_DEVICES)]
    frame["time"] = pd.to_datetime(frame["Local Date/Time"], dayfirst=True).dt.floor(f"{SLOT_MINUTES}min")
    frame = frame.rename(columns=CSV_COLUMNS)
    grid = pd.date_range(GRID_START, GRID_END, freq=f"{SLOT_MINUTES}min")
    per_monitor = {}
    for monitor_id, group in frame.groupby("Location Name"):
        means = group.groupby("time")[list(CSV_COLUMNS.values())].mean().reindex(grid)
        per_monitor[monitor_id] = means.interpolate(limit=2, limit_area="inside")   # fill gaps up to 20 min only
    return grid, per_monitor


def background(frame):
    """Unoccupied background of a real monitor: CO2 at its daily 10th percentile, real temperature and humidity."""
    base = frame.copy()
    base["co2"] = base["co2"].groupby(base.index.normalize()).transform(lambda v: v.quantile(0.1))
    return base.ffill().bfill()


def occupancy(use, hour):
    """Fraction of design occupancy on a weekday for a given space use."""
    if use == "meeting":
        return 1.0 if (10 <= hour < 11.5 or 14 <= hour < 15.5) else (0.1 if 8 <= hour < 17.5 else 0.0)
    if use == "lecture":
        return 1.0 if (9 <= hour < 11 or 13 <= hour < 15) else (0.05 if 8 <= hour < 18 else 0.0)
    if use == "carpark":
        return 1.0 if (7.5 <= hour < 9 or 16.5 <= hour < 18) else (0.3 if 9 <= hour < 16.5 else 0.0)
    if hour < 7.5 or hour >= 18.5:
        return 0.0
    if hour < 9:
        return (hour - 7.5) / 1.5
    if 12 <= hour < 13:
        return 0.6
    if hour < 17:
        return 1.0
    return (18.5 - hour) / 1.5


def simulate(use, kind, base, grid, rng):
    """Layer an occupancy pattern on a measured baseline; returns series by measure. Weekends are unoccupied."""
    peak_rise = rng.uniform(*CO2_PEAK_RISE[use])
    offset_temp = rng.uniform(-0.8, 0.8)
    series = {"co2": [], "temp": [], "rh": []}
    if kind in "BC":
        series["pm25"] = []
    if kind == "C":
        series["co"] = []
    rise = 0.0
    for idx, slot in enumerate(grid):
        hour = slot.hour + slot.minute / 60
        occ = occupancy(use, hour) if slot.weekday() < 5 else 0.0
        rise += (peak_rise * occ - rise) * 0.35
        row = base.iloc[idx]
        series["co2"].append(round(row["co2"] + rise + rng.gauss(0, 6), 1))
        series["temp"].append(round(row["temp"] + offset_temp + 1.2 * occ, 2))
        series["rh"].append(round(row["rh"] + rng.gauss(0, 0.3), 1))
        if "pm25" in series:
            spike = 24 * math.sin(math.pi * (hour - 12.2)) if use == "open_kitchen" and 12.2 <= hour < 13.2 else 0.0
            if use == "carpark":
                spike = 9 * occ
            series["pm25"].append(round(0.4 + spike + 2.5 * min(occ, 1) + abs(rng.gauss(0, 0.6)), 2))
        if "co" in series:
            traffic = 14 * occ if use == "carpark" else 0.6 * occ
            series["co"].append(round(0.4 + traffic + abs(rng.gauss(0, 0.3)), 2))
    return series


def blank_before_now(series, slots=12):
    """Make a monitor offline: no data for the last `slots` slots up to NOW_INDEX."""
    for values in series.values():
        for idx in range(NOW_INDEX - slots + 1, len(values)):
            values[idx] = None


def to_percent(level, x, y):
    """Convert preview pixel coordinates to % of the cropped level image."""
    left, top, right, bottom = CROPS[level]
    return round((x - left) / (right - left) * 100, 2), round((y - top) / (bottom - top) * 100, 2)


def real_series(kind, frame):
    """Real 10-minute means; PM2.5 only for B/C monitors (A-type have no PM sensor)."""
    keys = ["co2", "temp", "rh"] + (["pm25"] if kind in "BC" else [])
    return {key: [None if pd.isna(v) else round(float(v), 1 if key in ("co2", "rh") else 2) for v in frame[key]] for key in keys}


def main(csv_path, out_path):
    global NOW_INDEX
    grid, measured = load_measured(csv_path)
    real = [m for m in MONITORS if m[3] in measured]
    # "Now": the last slot where at least 90 % of the real monitors have a reading
    have = [sum(not pd.isna(measured[m[3]]["co2"].iloc[i]) for m in real) for i in range(len(grid))]
    NOW_INDEX = max(i for i, n in enumerate(have) if n >= 0.9 * len(real))
    l8_ids = sorted(m[3] for m in real if m[0] == 8)
    rng = random.Random(7)
    monitors = []
    for number, (level, room, use_label, source, x, y, use) in enumerate(MONITORS):
        since = 0
        if source in measured:
            monitor_id, kind = source, source[0]
            series = real_series(kind, measured[source])
            since = next(i for i, v in enumerate(series["co2"]) if v is not None)
        else:
            kind = source[0]
            base = background(measured[l8_ids[number % len(l8_ids)]])
            monitor_id = source if "-" in source else f"{kind}{level}-{rng.randrange(16**4):04x}"
            series = simulate(use, kind, base, grid, rng)
            if (level, room) in OFFLINE:
                blank_before_now(series)
        for values in series.values():   # nothing after "now"
            for idx in range(NOW_INDEX + 1, len(values)):
                values[idx] = None
        px, py = to_percent(level, x, y)
        monitors.append({"id": monitor_id, "kind": kind, "level": level, "room": room, "use": use_label,
                         "x": px, "y": py, "real": source in measured, "since": since, "series": series})
    days = pd.date_range(GRID_START[:10], GRID_END[:10])
    payload = {"slotMinutes": SLOT_MINUTES, "now": NOW_INDEX, "start": GRID_START[:10],
               "days": [f"{d:%a} {d.day} {d:%b}" for d in days], "weekend": [d.weekday() >= 5 for d in days],
               "times": [slot.strftime("%H:%M") for slot in grid], "monitors": monitors}
    with open(out_path, "w", encoding="utf-8") as handle:
        handle.write("// Generated by scripts/build_data.py from the AirGradient export of 3-10 Dec 2026: levels 7-8 real, levels 1-6 and 9 simulated.\n")
        handle.write("window.PBLOCK_DATA = " + json.dumps(payload, separators=(",", ":")) + ";\n")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
