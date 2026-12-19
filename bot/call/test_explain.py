"""sidecar.explain(): xom Telegram/py-tgcalls xatolari foydalanuvchiga tushunarli o'zbekcha matnga aylanishini tekshiradi."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import sidecar  # noqa: E402


class UserPrivacyRestrictedError(Exception):
    pass


class BadRequestError(Exception):
    pass


class TelegramServerError(Exception):
    pass


class TimedOutAnswer(Exception):
    pass


def kind(e):
    return sidecar.explain(e)[0]


def main():
    assert kind(UserPrivacyRestrictedError("The user's privacy settings do not allow you to do this (caused by RequestCallRequest)")) == "privacy"
    text = sidecar.explain(UserPrivacyRestrictedError("x"))[1]
    assert "Always allow" in text and "Privacy" in text, text
    assert kind(BadRequestError("RPCError 400: DH_G_A_HASH_INVALID (caused by RequestCallRequest)")) == "dh"
    assert kind(TelegramServerError()) == "server"
    assert kind(TimedOutAnswer()) == "unanswered"
    assert kind(RuntimeError("boshqa xato")) == "other"
    # xom Python xatosi o'zbekcha tushuntirishda "Traceback" bo'lmasligi kerak
    assert "Traceback" not in sidecar.explain(TelegramServerError())[1]
    print("explain sinovlari o'tdi")


if __name__ == "__main__":
    main()
