"""Bot text in English and Hindi. Simulated feeder, real phones: every message says so once."""
from __future__ import annotations

DTS = {"DT-07": "DT-07, Pulwama (simulated feeder)"}
BANDS = (16, 18, 20)

WELCOME = ("Baari makes homes on one transformer take turns when power returns, coldest first, "
           "so the transformer doesn't trip.\n"
           "Baari ट्रांसफ़ॉर्मर को बचाने के लिए घरों को बारी-बारी से हीटर चलाने देता है, सबसे ठंडे घर को पहले।\n\n"
           "This is a demo on a simulated feeder; your phone plays one home.\n"
           "Send /join DT-07 to become a home.")


def pick_band(dt_label: str) -> str:
    return f"You're joining {dt_label}.\nAt what room temperature do you start feeling cold?\nकितने तापमान पर आपको ठंड लगने लगती है?"


def joined(home_id: str, dt_label: str, lo: int) -> str:
    return (f"You are home {home_id} on {dt_label}, comfort from {lo} °C.\n"
            f"आप अब {dt_label} पर एक घर हैं।\n\n"
            "When the power comes back, wait here for your turn. /status shows where you are; "
            "/cold if someone at home is too cold; /leave to stop.")


def real_time(real_s: float) -> tuple[str, str]:
    """A real-time duration as "about N real seconds/minutes", in English and Hindi."""
    if real_s < 90:
        secs = max(10, round(real_s / 10) * 10)
        return f"about {secs} real seconds", f"लगभग {secs} सेकंड"
    mins = round(real_s / 60)
    return f"about {mins} real minute{'s' if mins != 1 else ''}", f"लगभग {mins} मिनट"


def turn_length(event: dict) -> tuple[str, str] | None:
    """How long a turn lasts in real time at this run's speed, in English and Hindi, or None if the
    event doesn't say. `turnSimMin` comes from the Baari policy, `timeScale` from the live run."""
    sim_min, scale = event.get("turnSimMin"), event.get("timeScale")
    if not sim_min or not scale:
        return None
    return real_time(float(sim_min) * 60.0 / float(scale))


def restore_soon(event: dict) -> str:
    """Before power returns: the one message that stops every heater switching on at once."""
    lead = event.get("leadSeconds")
    when_en, when_hi = real_time(float(lead)) if lead else ("soon", "जल्द")
    return (f"Power returns {'in ' if lead else ''}{when_en}. Please don't switch your heater on yet: "
            "wait here for your turn, coldest homes first, so the transformer doesn't trip.\n"
            f"बिजली {when_hi}{' में' if lead else ''} लौटेगी। अभी हीटर चालू न करें, यहाँ अपनी बारी का इंतज़ार करें, "
            "ताकि ट्रांसफ़ॉर्मर ट्रिप न हो।")


RESTORE_SOON_VOICE_HI = "बिजली जल्द लौटेगी। अभी हीटर चालू न करें, अपनी बारी का इंतज़ार करें।"


def grant(reason: str, event: dict | None = None) -> str:
    ev = event or {}
    if all(k in ev for k in ("tInC", "deficitC", "waitedMin")):
        why = (f"Your room is {ev['tInC']:g} °C, {ev['deficitC']:g} °C below your comfort level; "
               f"you waited {ev['waitedMin']:g} min.\n"
               f"आपका कमरा {ev['tInC']:g} °C है, आपकी सुविधा से {ev['deficitC']:g} °C कम; "
               f"आपने {ev['waitedMin']:g} मिनट इंतज़ार किया।")
    else:
        why = reason
    length = turn_length(ev)
    if length is None:
        head = "Your turn: switch your heater on now.\nआपकी बारी: अभी हीटर चालू करें।"
    else:
        en, hi = length
        head = (f"Your turn: switch your heater on now. At this demo's speed ({ev['timeScale']:g}x) "
                f"a turn lasts {en} ({ev['turnSimMin']:g} simulated min).\n"
                f"आपकी बारी: अभी हीटर चालू करें। इस डेमो की रफ़्तार पर बारी {hi} चलती है।")
    return f"{head}\n\n{why}"


GRANT_VOICE_HI = "आपकी बारी आ गई है। अभी अपना हीटर चालू करें।"


def revoke(reason: str) -> str:
    if reason.startswith("rotated"):
        return ("Please switch your heater off now, so a colder home can warm up. You'll get another turn.\n"
                "कृपया अभी हीटर बंद करें, ताकि ज़्यादा ठंडे घर को गर्मी मिल सके। आपकी बारी फिर आएगी।")
    return ("Please switch your heater off now: the transformer is overloaded.\n"
            "कृपया अभी हीटर बंद करें, ट्रांसफ़ॉर्मर पर लोड ज़्यादा है।")


def served(reason: str) -> str:
    return ("You're warm now. Please switch the heater off so others get their turn. Thank you!\n"
            "आपका कमरा गर्म हो गया है। कृपया हीटर बंद करें ताकि दूसरों की बारी आ सके। धन्यवाद!")


COLD_OK = "Noted: your home moves up the queue this evening.\nठीक है, आज शाम आपके घर को पहले बारी मिलेगी।"
COLD_USED = "You've already used /cold this evening. / आप आज शाम /cold इस्तेमाल कर चुके हैं।"
NOT_JOINED = "You haven't joined yet. Send /join DT-07."
LEFT = "You've left. Thanks for helping! / धन्यवाद!"
UNKNOWN_DT = "Only DT-07 is open in this demo. Send /join DT-07."
