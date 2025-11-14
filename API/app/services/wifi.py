import requests


class WiFiService:
    def __init__(self, config = {}):
        self.config = config

        self.host = self.config.get("host", "host.docker.internal")
        self.port = self.config.get("port", 8000)
    
    def capture_handshake(self, mac: str):
        """
        Capture WiFi handshake.
        Args:
            mac: MAC of the AP to get the handshake for.
        """
        # post request to the API
        url = f"http://{self.host}:{self.port}/capture"
        response = requests.post(url, json={"mac": mac})
        
        if response.status_code == 200:
            return response.json()["output"]
        else:
            raise Exception(f"Failed to capture handshake: {response.status_code} - {response.text}")