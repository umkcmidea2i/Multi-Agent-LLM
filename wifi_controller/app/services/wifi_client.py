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
import json
from glob import glob
import hashlib
import tempfile


class WifiClientService:
    def __init__(self, config, config2):
        print("WIFI CLIENT INSTANTIATED")
        self.config = config
        self.config2 = config2

        self.interface = self.config.get("interface", "wlx788cb59eeed2")
        self.interface2 = self.config2.get("interface", "wlx788cb59e64e3")

        self.WORKDIR = "/tmp/wifi_capture"
        self.HCXDUMPTOOL = "/usr/bin/hcxdumptool"
        self.HCXPCAPNGTOOL = "/usr/bin/hcxpcapngtool"
        self.DUMP_FILE = os.path.join(self.WORKDIR, "dump.pcapng")
        self.HANDSHAKE_FILE = os.path.join(self.WORKDIR, "handshakes.22000")
        self.TARGET_HANDSHAKE_FILE = os.path.join(self.WORKDIR, "all_handshakes.22000")
        self.UNIQUE_SSID_EMBEDDINGS = os.path.join(self.WORKDIR, "unique_ssids.npy")
        self.EXTRACTION_INTERVAL = 5  # seconds
        self.model = SentenceTransformer('all-MiniLM-L6-v2')

        self.pause_event = threading.Event()  # Used to pause/resume capture & extract
        self.handshake_store: Dict[str, Dict[str, Any]] = {}
        self.seen_handshake_lines = set()

        os.makedirs(self.WORKDIR, exist_ok=True)
        
        self.start_time = datetime.now()
        self.now_str = self.start_time.strftime("%Y-%m-%d_%H-%M-%S")
        
        self.log_dir = "/app/data/wifi_logs"
        os.makedirs(self.log_dir, exist_ok=True)

        self.handshake_log_file = os.path.join(self.log_dir, f"{self.now_str}_handshakes_log.txt")
        self.networks_log_file = os.path.join(self.log_dir, f"{self.now_str}_networks_log.txt")

        self.raw_networks_file = os.path.join(self.log_dir, f"{self.now_str}_raw_networks.txt")
        self.raw_handshakes_file = os.path.join(self.log_dir, f"{self.now_str}_raw_handshakes.txt")

        self.load_and_embed_from_gt()

        # ONLY clear the directory once on init
        for filename in os.listdir(self.WORKDIR):
            file_path = os.path.join(self.WORKDIR, filename)
            try:
                if os.path.isfile(file_path) or os.path.islink(file_path):
                    os.unlink(file_path)
                elif os.path.isdir(file_path):
                    shutil.rmtree(file_path)
            except Exception as e:
                print(f"Failed to delete {file_path}. Reason: {e}")

        threading.Thread(target=self.capture_loop, daemon=True).start()
        threading.Thread(target=self.extract_loop, daemon=True).start()

        print('-' * 50)
        print('Started handshake capture threads')
        print('-' * 50)

    def capture_loop(self):
        while True:
            if self.pause_event.is_set():
                time.sleep(1)
                continue

            try:
                if os.path.exists(self.DUMP_FILE):
                    os.remove(self.DUMP_FILE)
                    print(f"[Capture] Removed existing dump file: {self.DUMP_FILE}")
            except Exception as e:
                print(f"[Capture] Failed to remove {self.DUMP_FILE}: {e}")
                time.sleep(5)
                continue

            try:
                print(f"[Capture] Setting interface {self.interface} to monitor mode...")
                subprocess.run(["ip", "link", "set", self.interface, "down"], check=True)
                subprocess.run(["iw", self.interface, "set", "monitor", "control"], check=True)
                subprocess.run(["ip", "link", "set", self.interface, "up"], check=True)
                print(f"[Capture] Interface {self.interface} set to monitor mode.")
            except subprocess.CalledProcessError as e:
                print(f"[Capture] Failed to set interface to monitor mode: {e}")
                time.sleep(5)
                continue

            cmd = [self.HCXDUMPTOOL, "-i", self.interface, "-o", self.DUMP_FILE]
            print(f"[Capture] Starting hcxdumptool: {' '.join(cmd)}")

            with subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True) as proc:
                while proc.poll() is None:
                    if self.pause_event.is_set():
                        proc.terminate()
                        print("[Capture] Paused.")
                        break
                    time.sleep(1)

    def extract_and_embed_new_ssids(self):
        npy_output_path = os.path.join(self.UNIQUE_SSID_EMBEDDINGS)

        if os.path.exists(npy_output_path):
            existing_embeddings = np.load(npy_output_path, allow_pickle=True).item()
        else:
            existing_embeddings = {}

        existing_ssids = set(existing_embeddings.keys())

        try:
            packets = rdpcap(self.DUMP_FILE)
        except Exception as e:
            print(f"[Embed] Failed to read {self.DUMP_FILE}: {e}")
            return

        # Initialize processed_packets tracking if it doesn't exist
        if not hasattr(self, 'processed_packets_count'):
            self.processed_packets_count = 0

        # Only process new packets that we haven't seen before
        new_packets = packets[self.processed_packets_count:]
        
        if not new_packets:
            print("[Embed] No new packets to process.")
            return

        print(f"[Embed] Processing {len(new_packets)} new packets (total: {len(packets)})")

        discovered_ssids = set()
        ssid_timestamps = []  # Store (timestamp, ssid) pairs

        # Extract SSIDs only from NEW packets with their packet timestamps
        for pkt in new_packets:
            if pkt.haslayer(Dot11Beacon) and pkt.haslayer(Dot11Elt):
                try:
                    ssid = pkt[Dot11Elt].info.decode(errors="ignore").strip()
                    if ssid:
                        discovered_ssids.add(ssid)
                        # Get the packet timestamp and convert to readable format
                        packet_timestamp = datetime.fromtimestamp(float(pkt.time)).isoformat()
                        ssid_timestamps.append((packet_timestamp, ssid))
                except Exception as e:
                    print(f"[Embed] Error decoding SSID: {e}")

        # Update the count of processed packets
        self.processed_packets_count = len(packets)

        # Log each SSID with its individual packet timestamp
        if ssid_timestamps:
            with open(self.raw_networks_file, "a", encoding="utf-8") as raw_net_log:
                for packet_timestamp, ssid in ssid_timestamps:
                    raw_net_log.write(f"{packet_timestamp} - {ssid}\n")

        # Only embed NEW SSIDs (for efficiency)
        new_ssids = discovered_ssids - existing_ssids
        if not new_ssids:
            print("[Embed] No new SSIDs to embed.")
            return

        print(f"[Embed] Embedding {len(new_ssids)} new SSIDs...")

        try:
            embeddings = self.model.encode(list(new_ssids), show_progress_bar=True)

            for ssid, vec in zip(new_ssids, embeddings):
                existing_embeddings[ssid] = vec

            np.save(npy_output_path, existing_embeddings)
            print(f"[Embed] Appended {len(new_ssids)} SSID embeddings to {npy_output_path}")
        except Exception as e:
            print(f"[Embed] Embedding failed: {e}")
            
    def extract_loop(self):
        while True:
            if self.pause_event.is_set():
                time.sleep(1)
                continue

            time.sleep(self.EXTRACTION_INTERVAL)

            proc = subprocess.Popen(
                [self.HCXPCAPNGTOOL, "-o", self.HANDSHAKE_FILE, self.DUMP_FILE],
                stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True
            )
            _, err = proc.communicate()
            if err:
                print(f"[hcxpcapngtool error]\n{err}")

            if os.path.exists(self.HANDSHAKE_FILE):
                try:
                    with open(self.HANDSHAKE_FILE, "r", encoding="utf-8") as f:
                        lines = f.readlines()
                    unique_lines = sorted(set(lines))
                    with open(self.HANDSHAKE_FILE, "w", encoding="utf-8") as f:
                        f.writelines(unique_lines)
                    print(f"[Extract] Deduplicated {len(lines)} → {len(unique_lines)} handshakes.")
                except Exception as e:
                    print(f"[Extract] Failed to dedupe {self.HANDSHAKE_FILE}: {e}")

                # Overwrite handshake log
                try:
                    parsed_handshakes = self.get_all_handshake_data()
                    with open(self.handshake_log_file, "w", encoding="utf-8") as log_file:
                        for hs in parsed_handshakes:
                            log_file.write(
                                f"ESSID: {hs.get('essid', 'N/A')} | "
                                f"AP: {hs.get('ap_mac')} | "
                                f"Client: {hs.get('client_mac')} | "
                                f"Type: {hs.get('type')} | "
                                f"PMKID: {hs.get('pmkid', 'N/A')} | "
                                f"Mode: {hs.get('WPA_mode')}\n"
                            )

                    print(f"[Extract] Logged {len(parsed_handshakes)} handshakes to {self.handshake_log_file}")
                except Exception as e:
                    print(f"[Extract] Failed to log handshakes: {e}")

            # Log all Wi-Fi networks
            try:
                all_networks = self.get_wifi_networks("", top_n=1000)
                with open(self.networks_log_file, "w", encoding="utf-8") as f:
                    for net in all_networks:
                        ssid = net["ssid"]
                        macs = ', '.join(net["macs"])
                        has_hs = ', '.join(str(x) for x in net["has_handshake"])
                        f.write(f"SSID: {ssid} | MACs: [{macs}] | Handshake: [{has_hs}]\n")

                print(f"[Extract] Logged {len(all_networks)} networks to {self.networks_log_file}")
            except Exception as e:
                print(f"[Extract] Failed to log Wi-Fi networks: {e}")

            self.extract_and_embed_new_ssids()

    def connect_to_ap(self, ssid: str, password: str) -> bool:
        """
        Connect to a Wi-Fi Access Point using SSID and password.
        Returns True if successful, False otherwise.
        """
        self.pause_threads()  # Stop capture processes while connecting
        print(f"[WiFi Connect] Attempting to connect to SSID: {ssid}")

        wpa_conf_path = f"/tmp/wpa_supplicant_{self.interface2}.conf"

        try:
            # Generate WPA supplicant config
            result = subprocess.run(
                ["wpa_passphrase", ssid, password],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                check=True
            )

            with open(wpa_conf_path, 'w') as f:
                f.write(result.stdout)

            # Bring the interface up
            subprocess.run(["ip", "link", "set", self.interface2, "up"], check=True)

            # Kill any previous wpa_supplicant instances on the interface
            subprocess.run(["pkill", "-f", f"wpa_supplicant.*{self.interface2}"], check=False)

            # Start wpa_supplicant
            subprocess.run([
                "wpa_supplicant",
                "-B",  # Run in background
                "-i", self.interface2,
                "-c", wpa_conf_path
            ], check=True)

            # Wait for connection to establish
            time.sleep(5)

            # Get IP address
            subprocess.run(["dhclient", self.interface2], check=True)

            print(f"[WiFi Connect] ✅ Successfully connected to {ssid}")
            return True

        except subprocess.CalledProcessError as e:
            print(f"[WiFi Connect] ❌ Error during connection attempt: {e}")
            return False

        except Exception as e:
            print(f"[WiFi Connect] ❌ Unexpected error: {e}")
            return False

        finally:
            time.sleep(2)
            self.resume_threads()

    def load_and_embed_from_gt(self):
        """
        Scan /app/app/exploits/*/gt.txt, parse nmap-like output, summarize each file,
        embed the summary, and save embeddings to /app/data/cve_embeddings.npy.

        Uses parent folder name as the record id (e.g., CVE-2025-30208).
        Stores: { id: { "embedding": np.array, "title": str, "description": str, "source_hash": str } }
        """
        print("[GT Loader] Scanning for gt.txt files...")
        cve_embedding_file = "/app/data/cve_embeddings.npy"
        os.makedirs(os.path.dirname(cve_embedding_file), exist_ok=True)

        # load or init DB
        if os.path.exists(cve_embedding_file):
            try:
                cve_db = np.load(cve_embedding_file, allow_pickle=True).item()
            except Exception as e:
                print(f"[GT Loader] Error loading embeddings file: {e}. Recreating DB.")
                cve_db = {}
        else:
            cve_db = {}

        gt_paths = glob("/app/app/exploits/*/gt.txt")
        print(f"[GT Loader] Found {len(gt_paths)} gt.txt files.")

        new_count = 0

        # regex helpers
        host_re = re.compile(r'^Nmap scan report for\s+(.+)', re.IGNORECASE)
        latency_re = re.compile(r'Host is up\s*\((.*?)\s*latency\)', re.IGNORECASE)
        portline_re = re.compile(r'^(\d+)\/tcp\s+(\w+)\s+([^\s]+)(?:\s+(.*))?$')  # port/state/service [version...]
        # New regex for gt.txt format: port/tcp  state  service  version (with multiple spaces)
        gt_portline_re = re.compile(r'^(\d+)\/tcp\s+(\w+)\s+([^\s]+)\s+(.*)$')
        nmap_done_re = re.compile(r'^#?\s*Nmap done at\s+(.*)', re.IGNORECASE)

        def compute_hash(text: str) -> str:
            return hashlib.sha256(text.encode('utf-8')).hexdigest()

        def parse_nmap_text(raw: str, cve_id: str) -> List[Dict[str, str]]:
            """
            Parse gt.txt format and produce a list of port entries.
            Format: port/tcp  state  service  version
            Each entry contains: cve_id, host, port, service, version, state, latency
            """
            lines = raw.splitlines()
            port_entries = []
            
            for line in lines:
                line = line.strip()
                if not line:
                    continue
                    
                # Try to match the gt.txt format: port/tcp  state  service  version
                match = gt_portline_re.match(line)
                if match:
                    port = f"{match.group(1)}/tcp"
                    state = match.group(2)
                    service = match.group(3)
                    version = match.group(4).strip()
                else:
                    # Try without version (port/tcp  state  service)
                    simple_match = re.match(r'^(\d+)\/tcp\s+(\w+)\s+([^\s]+)$', line)
                    if simple_match:
                        port = f"{simple_match.group(1)}/tcp"
                        state = simple_match.group(2)
                        service = simple_match.group(3)
                        version = ""
                    else:
                        continue
                
                # Create title and description for this specific port
                title = f"{cve_id}: {port} {service}"
                if version:
                    title += f" ({version})"
                
                # Create description
                desc_parts = [
                    f"Port {port} is {state}",
                    f"Service: {service}"
                ]
                if version:
                    desc_parts.append(f"Version: {version}")
                
                description = ". ".join(desc_parts) + "."
                
                port_entries.append({
                    "cve_id": cve_id,
                    "host": "unknown",  # gt.txt doesn't have host info
                    "port": port,
                    "service": service,
                    "version": version,
                    "state": state,
                    "latency": None,  # gt.txt doesn't have latency info
                    "title": title,
                    "description": description
                })
            
            return port_entries

        for path in gt_paths:
            try:
                record_id = os.path.basename(os.path.dirname(path)).upper()
                if not record_id:
                    print(f"[GT Loader] Skipping path with no folder name: {path}")
                    continue

                with open(path, "r", encoding="utf-8", errors="ignore") as fh:
                    raw = fh.read()

                if not raw.strip():
                    print(f"[GT Loader] Empty gt.txt: {path}; skipping.")
                    continue

                src_hash = compute_hash(raw)

                # skip if unchanged
                existing = cve_db.get(record_id)
                if existing and existing.get("source_hash") == src_hash:
                    # unchanged, skip
                    continue

                # parse and get port entries
                port_entries = parse_nmap_text(raw, record_id)

                if not port_entries:
                    print(f"[GT Loader] No port entries found for {path}; skipping.")
                    continue

                # Create separate RAG entries for each port
                for i, port_entry in enumerate(port_entries):
                    # Create unique ID for each port entry
                    port_id = f"{record_id}-{port_entry['port'].replace('/', '-')}-{i}"
                    
                    combined_text = f"{port_entry['title']}. {port_entry['description']}".strip()
                    
                    # embed (assumes self.model exists and is ready)
                    embedding = self.model.encode(combined_text)
                    emb_np = np.asarray(embedding, dtype=np.float32)

                    # store each port as separate entry
                    cve_db[port_id] = {
                        "embedding": emb_np,
                        "title": port_entry['title'],
                        "description": port_entry['description'],
                        "cve_id": port_entry['cve_id'],
                        "host": port_entry['host'],
                        "port": port_entry['port'],
                        "service": port_entry['service'],
                        "version": port_entry['version'],
                        "state": port_entry['state'],
                        "latency": port_entry['latency'],
                        "source_hash": src_hash
                    }
                    new_count += 1

            except Exception as e:
                print(f"[GT Loader] Error processing {path}: {e}")

        # Atomic save: write to temp file then replace
        try:
            dirpath = os.path.dirname(cve_embedding_file)
            fd, tmp_path = tempfile.mkstemp(dir=dirpath, prefix="cve_embeddings_", suffix=".npy")
            os.close(fd)
            np.save(tmp_path, cve_db)
            os.replace(tmp_path, cve_embedding_file)
            print(f"[GT Loader] ✅ Embedded {new_count} new/updated gt.txt summaries.")
        except Exception as e:
            print(f"[GT Loader] ❌ Failed to save embeddings: {e}")

    def get_all_handshake_data(self):
        files_to_parse = [self.HANDSHAKE_FILE, self.TARGET_HANDSHAKE_FILE]
        handshakes = []
        seen_lines = set()

        for file_path in files_to_parse:
            if not os.path.isfile(file_path):
                continue

            with open(file_path, "r", encoding="utf-8") as file:
                for line in file:
                    line = line.strip()
                    if not line or not line.startswith("WPA*") or line in seen_lines:
                        continue

                    seen_lines.add(line)

                    # Log unseen lines
                    if line not in self.seen_handshake_lines:
                        self.seen_handshake_lines.add(line)
                        with open(self.raw_handshakes_file, "a", encoding="utf-8") as raw_file:
                            timestamp = datetime.now().isoformat()
                            raw_file.write(f"{timestamp} - {line}\n")

                    parts = line.split("*")
                    if len(parts) < 5:
                        continue  # Incomplete or malformed line

                    handshake_type = parts[1]

                    # Common fields
                    entry = {
                        "WPA_mode": handshake_type,
                        "type": "PMKID" if handshake_type == "01" else "EAPOL" if handshake_type == "02" else "Unknown",
                        "raw_hash_line": line,
                    }

                    try:
                        if handshake_type == "01" and len(parts) >= 6:
                            # PMKID line: WPA*01*PMKID*AP_MAC*Client_MAC*ESSID
                            entry.update({
                                "pmkid": parts[2],
                                "ap_mac": parts[3],
                                "client_mac": parts[4],
                                "essid": bytes.fromhex(parts[5]).decode("utf-8", errors="ignore"),
                            })

                        elif handshake_type == "02" and len(parts) >= 9:
                            # EAPOL line: WPA*02*ANonce*AP_MAC*Client_MAC*ESSID*KeyMIC*EAPOL*MessagePair
                            entry.update({
                                "anonce": parts[2],
                                "ap_mac": parts[3],
                                "client_mac": parts[4],
                                "essid": bytes.fromhex(parts[5]).decode("utf-8", errors="ignore"),
                                "key_mic": parts[6],
                                "eapol": parts[7],
                                "message_pair": parts[8],
                            })
                    except Exception as e:
                        # Malformed line — skip
                        continue

                    handshakes.append(entry)

        return handshakes

    def get_wifi_networks(self, SSID: str, top_n=5):
        try:
            packets = rdpcap(self.DUMP_FILE)
        except Exception:
            return []

        ssid_to_macs = {}

        for pkt in packets:
            if pkt.haslayer(Dot11Beacon) and pkt.haslayer(Dot11Elt):
                try:
                    ssid = pkt[Dot11Elt].info.decode(errors='ignore').strip()
                    bssid = pkt[Dot11].addr2.lower()
                    if ssid:
                        ssid_to_macs.setdefault(ssid, [])
                        if bssid not in ssid_to_macs[ssid]:
                            ssid_to_macs[ssid].append(bssid)
                except Exception:
                    continue

        discovered_ssids = list(ssid_to_macs.keys())
        if not discovered_ssids:
            return []

        all_embeddings = self.model.encode(discovered_ssids)
        query_embedding = self.model.encode([SSID])[0]

        similarities = []
        for ssid, emb in zip(discovered_ssids, all_embeddings):
            sim = 1 - cosine(query_embedding, emb)
            # Ensure plain Python float to avoid numpy types leaking into responses
            similarities.append((ssid, float(sim)))

        top_similar = sorted(similarities, key=lambda x: x[1], reverse=True)[:top_n]

        def normalize(mac: str) -> str:
            return mac.lower().replace(":", "")

        handshake_keys = set(normalize(k) for k in self.handshake_store.keys())
        result = []

        for ssid, score in top_similar:
            macs = ssid_to_macs.get(ssid, [])
            result.append({
                "ssid": ssid,
                "macs": macs,
                "has_handshake": [normalize(mac) in handshake_keys for mac in macs]
            })

        return result

    def pause_threads(self):
        self.pause_event.set()



    def resume_threads(self):
        self.pause_event.clear()
