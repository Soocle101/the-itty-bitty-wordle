from urllib.error import HTTPError
from urllib.request import urlopen

SDK_URL = "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js"
MAINTENANCE_URL = (
    "https://firestore.googleapis.com/v1/projects/the-itty-bitty-wordle/"
    "databases/(default)/documents/config/maintenance"
)


def check_services(open_url=urlopen):
    with open_url(SDK_URL, timeout=30) as response:
        if response.status != 200:
            raise RuntimeError(f"Firebase SDK returned HTTP {response.status}")
        response.read(1)
    try:
        with open_url(MAINTENANCE_URL, timeout=30) as response:
            if response.status != 200:
                raise RuntimeError(f"Firestore returned HTTP {response.status}")
    except HTTPError as error:
        if error.code != 404:
            raise
        print("Maintenance document does not exist; Firestore responded with HTTP 404.")
    print("Firebase SDK and public Firestore maintenance endpoint are reachable.")


if __name__ == "__main__":
    check_services()
