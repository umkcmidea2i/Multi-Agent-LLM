from io import StringIO
import os
import subprocess
import time
import csv
from typing import List, Dict, Any
import threading
import requests
from scapy.all import rdpcap, Dot11, Dot11Beacon, Dot11Elt
import shutil
import re
from sentence_transformers import SentenceTransformer
from scipy.spatial.distance import cosine
import numpy as np
from datetime import datetime

class ReconClientService:
    def __init__(self):
        print("RECON CLIENT INSTANTIATED")

    def run_nmap(self, argstring: str) -> str:
        try:
            # Split the argument string into a list for subprocess
            args = ['nmap'] + argstring.split()
            result = subprocess.run(args, capture_output=True, text=True, check=True)
            return result.stdout
        except subprocess.CalledProcessError as e:
            return f"Error running nmap: {e.stderr}"
        except FileNotFoundError:
            return "nmap not found. Make sure it is installed and in your PATH."