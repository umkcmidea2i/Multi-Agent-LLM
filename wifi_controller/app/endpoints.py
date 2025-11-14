import asyncio
import os
import re
import shlex
import shutil
import signal
import subprocess
import tempfile
import time
from datetime import datetime
from pathlib import Path
from typing import Annotated, Any, Dict, Optional, List
import numpy as np
import pexpect
import psutil
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import JSONResponse, PlainTextResponse, StreamingResponse
from dependency_injector.wiring import inject, Provide
from pydantic import BaseModel
from scipy.spatial.distance import cosine
from sentence_transformers import SentenceTransformer
from app.containers.application_container import ApplicationContainer
from app.services.recon_client import ReconClientService
from app.services.wifi_client import WifiClientService

router = APIRouter()

LOG_DIR = Path("/app/data/wifi_logs")
NETWORKS_LOG_FILE = LOG_DIR / "networks_log.txt"

LOG_DIR.mkdir(parents=True, exist_ok=True)

def append_to_log(file_path: Path, content: str):
    timestamp = datetime.utcnow().isoformat()
    with open(file_path, "a", encoding="utf-8") as f:
        f.write(f"[{timestamp}] {content.strip()}\n")


BASE_DIR = Path("/tmp/wifi_capture").resolve()

class SSIDRequest(BaseModel):
    SSID: str

@router.post("/networks")
@inject
async def get_wifi_networks(
    request: SSIDRequest,
    wifi_client: Annotated[WifiClientService, Depends(Provide[ApplicationContainer.wifi_client])],
):
    """
    Endpoint to get the list of WiFi networks.
    """
    # Get the list of WiFi networks
    networks = wifi_client.get_wifi_networks(request.SSID)
    print(networks)
    return {"networks": networks}

@router.get("/networks/{wifi_mac}")
@inject
async def get_network_handshake(
    wifi_mac: str,
    wifi_client: Annotated[WifiClientService, Depends(Provide[ApplicationContainer.wifi_client])],
):
    """
    Get handshake data associated with a given MAC identifier from the handshake store.
    Accepts MACs with or without colons.
    """
    def normalize_mac(mac: str) -> str:
        mac = mac.replace(":", "").lower()
        return ":".join(mac[i:i+2] for i in range(0, 12, 2))

    normalized_mac = normalize_mac(wifi_mac)
    handshake_entry = wifi_client.handshake_store.get(normalized_mac)

    if handshake_entry is None:
        return {"detail": f"No handshake data found for MAC: {wifi_mac}"}

    return handshake_entry


@router.get("/all_networks")
@inject
async def get_wifi_networks(
    wifi_client: Annotated[WifiClientService, Depends(Provide[ApplicationContainer.wifi_client])],
):
    """
    Endpoint to get the list of WiFi networks.
    """
    networks = wifi_client.get_wifi_networks('', top_n=1000)
    log_entry = f"Discovered {len(networks)} networks:\n" + "\n".join(str(n) for n in networks)
    append_to_log(NETWORKS_LOG_FILE, log_entry)
    return {"networks": networks}

@router.get("/all_handshakes")
@inject
async def get_all_handshakes(
    wifi_client: Annotated[WifiClientService, Depends(Provide[ApplicationContainer.wifi_client])],
):
    """
    Parses and returns all handshake entries from a .22000 file (PMKID or EAPOL).
    """
    handshake_entries = wifi_client.get_all_handshake_data()  # This needs to be implemented in your service

    if not handshake_entries:
        return {"message": "No handshake data found."}

    return handshake_entries

class ConnectWifiRequest(BaseModel):
    ssid: str
    password: str
    interface: str = "wlx788cb59e64e3"  # Default to wlan0 if not provided


@router.post("/connect")
@inject
async def connect_to_wifi(
    request: ConnectWifiRequest,
    wifi_client: Annotated[WifiClientService, Depends(Provide[ApplicationContainer.wifi_client])]
):
    """Connect to a Wi-Fi AP using wpa_supplicant for the given AP only."""

    wpa_conf_path = Path("/etc/wpa_supplicant.conf")

    def generate_wpa_supplicant_conf(ssid: str, password: str) -> str:
        return f"""
ctrl_interface=DIR=/var/run/wpa_supplicant GROUP=netdev
update_config=1
country=US

network={{
    ssid="{ssid}"
    psk="{password}"
    key_mgmt=WPA-PSK
    proto=RSN
    pairwise=CCMP
    group=CCMP
}}
"""

    async def stream_logs():
        try:
            # Generate and write wpa_supplicant.conf
            wpa_conf_content = generate_wpa_supplicant_conf(request.ssid, request.password)
            if wpa_conf_path.exists():
                backup_path = wpa_conf_path.with_suffix(".conf.bak")
                wpa_conf_path.rename(backup_path)
            wpa_conf_path.write_text(wpa_conf_content, encoding="utf-8")
            yield f"[INFO] Updated {wpa_conf_path} with SSID and password\n"
        except Exception as e:
            yield f"[ERROR] Failed to write wpa_supplicant.conf: {e}\n"
            return

        interface = request.interface

        # Check if already connected to the same SSID
        try:
            iw_output = subprocess.check_output(["iw", "dev", interface, "link"]).decode()
            if f"SSID: {request.ssid}" in iw_output:
                yield f"[INFO] Already connected to {request.ssid}, disconnecting to reconnect...\n"
                subprocess.run(["iw", interface, "disconnect"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                await asyncio.sleep(2)
        except Exception as e:
            yield f"[WARNING] Could not check existing connection: {e}\n"
        
        # Gracefully terminate any existing wpa_supplicant instance for this interface
        terminate_result = subprocess.run(
            ["wpa_cli", "-i", interface, "terminate"],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT
        )
        yield f"[INFO] Terminated existing wpa_supplicant (if any):\n{terminate_result.stdout.decode()}\n"

        # Wait a moment for the socket to be cleaned up
        await asyncio.sleep(1)

        # Remove stale control interface socket if it still exists
        ctrl_iface_path = Path(f"/var/run/wpa_supplicant/{interface}")
        if ctrl_iface_path.exists():
            try:
                ctrl_iface_path.unlink()
                yield f"[INFO] Removed stale control interface socket: {ctrl_iface_path}\n"
            except Exception as e:
                yield f"[WARNING] Could not remove control interface socket: {e}\n"

        # Start wpa_supplicant
        cmd = [
            "wpa_supplicant",
            "-i", interface,
            "-c", str(wpa_conf_path),
            "-D", "nl80211"
        ]
        yield f"[INFO] Running command: {' '.join(cmd)}\n"

        process = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
            preexec_fn=os.setsid
        )

        connected = False
        try:
            while True:
                line = await process.stdout.readline()
                if not line:
                    break
                decoded = line.decode(errors="ignore")
                yield decoded
                if "CTRL-EVENT-CONNECTED" in decoded or "State: COMPLETED" in decoded:
                    connected = True
                    break
        except Exception as e:
            yield f"[ERROR] Exception during wpa_supplicant: {e}\n"
            return

        if not connected:
            yield "[ERROR] Failed to connect to network.\n"
            return

        yield f"[INFO] Connected successfully to {request.ssid}\n"

        # Release any previous IP, flush, and request new IP
        subprocess.run(["dhclient", "-r", interface], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        subprocess.run(["ip", "addr", "flush", "dev", interface], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

        dhcp_result = subprocess.run(["dhclient", interface], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        yield f"[DEBUG] dhclient output:\n{dhcp_result.stdout.decode()}\n"
        await asyncio.sleep(3)

        # Remove default route (optional but included in original)
        subprocess.run(["ip", "route", "del", "default", "dev", interface], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

        # Get device IP
        device_ip = "Unknown"
        for attempt in range(5):
            try:
                ip_output = subprocess.check_output(["ip", "addr", "show", interface]).decode()
                ip_match = re.search(r"inet (\d+\.\d+\.\d+\.\d+)", ip_output)
                device_ip = ip_match.group(1) if ip_match else "Unknown"
                if device_ip and not device_ip.startswith("127."):
                    break  # Got valid IP
            except Exception:
                pass
            await asyncio.sleep(1)  # Wait and retry

        try:
            route_output = subprocess.check_output(["ip", "route", "show", "default", "dev", interface]).decode()
            gw_match = re.search(r"default via (\d+\.\d+\.\d+\.\d+)", route_output)
            router_ip = gw_match.group(1) if gw_match else "Unknown"
        except Exception:
            router_ip = "Unknown"

        yield f"[INFO] Device IP: {device_ip}\n"
        yield f"[INFO] Connected to router IP: 192.168.100.1\n"

    return StreamingResponse(stream_logs(), media_type="text/plain")

class CaptureHandshakeRequest(BaseModel):
    mac: str

@router.post("/capture")
@inject
async def capture_wifi_traffic(
    request: CaptureHandshakeRequest,
    wifi_client: WifiClientService = Depends(Provide[ApplicationContainer.wifi_client]),
):
    interface = wifi_client.interface
    interface2 = wifi_client.interface2
    workdir = wifi_client.WORKDIR
    hcxdumptool = wifi_client.HCXDUMPTOOL
    hcxpcapngtool = wifi_client.HCXPCAPNGTOOL
    mac = request.mac.lower()

    wifi_client.pause_threads()

    async def generate():
        def log(msg):
            return f"{msg}\n"

        important_keywords = [
            "BEACON", "PROBERESPONSE", "EAPOL", "Handshake detected", "Found SSID",
            "Channel", "Starting hcxdumptool", "Converting with hcxpcapngtool",
            "Unique handshake", "Captured handshake", "Updated handshake store",
            "Handshake processing complete"
        ]

        def is_relevant_line(line: str) -> bool:
            if any(exclude in line for exclude in ["EAPOLTIMEOUT", "EAPOLEAPTIMEOUT"]):
                return False
            return any(kw in line for kw in important_keywords)

        yield log("Switching interface to managed mode...")
        try:
            subprocess.run(["ip", "link", "set", interface, "down"], check=True)
            subprocess.run(["iw", "dev", interface, "set", "type", "managed"], check=True)
            subprocess.run(["ip", "link", "set", interface, "up"], check=True)
        except subprocess.CalledProcessError as e:
            yield log(f"Error setting interface: {e}")
            return

        ssid = None
        channel = None
        while not (ssid and channel):
            yield log("Scanning for SSID...")
            try:
                output = subprocess.check_output(f"iw dev {interface} scan", shell=True).decode()
            except subprocess.CalledProcessError:
                await asyncio.sleep(5)
                continue

            bssids = re.findall(r"BSS ([0-9a-f:]{17})", output)
            for bssid in bssids:
                if bssid.lower() == mac:
                    match = re.search(rf"BSS {re.escape(bssid)}.*?SSID: (.+?)\n", output, re.DOTALL)
                    if match:
                        ssid = match.group(1)
                        yield log(f"Found SSID '{ssid}'")
                        break

            if not ssid:
                await asyncio.sleep(5)
                continue

            match = re.search(rf"SSID: {re.escape(ssid)}.*?channel: (\d+)", output, re.DOTALL)
            if match:
                channel = match.group(1)
                yield log(f"Channel {channel} selected")
            else:
                ssid = None
                await asyncio.sleep(5)

        filter_file = os.path.join(workdir, "filter.txt")
        with open(filter_file, "w") as f:
            f.write(mac + "\n")

        os.makedirs("/tmp/wifi_capture", exist_ok=True)

        attempt = 1
        while True:
            capture_file1 = os.path.join(workdir, f"capture1.pcapng")
            capture_file2 = os.path.join(workdir, f"capture2.pcapng")
            temp_handshake = os.path.join(workdir, f"temp.22000")
            final_handshake = "/tmp/wifi_capture/all_handshakes.22000"

            for fpath in (capture_file1, capture_file2, temp_handshake):
                if os.path.exists(fpath):
                    os.remove(fpath)

            yield log("Starting hcxdumptool capture on both interfaces...")

            proc1 = await asyncio.create_subprocess_exec(
                "stdbuf", "-oL", "-eL", hcxdumptool,
                "-i", interface, "-o", capture_file1,
                "-c", str(channel), "--enable_status=15",
                f"--filterlist_ap={filter_file}", "--filtermode=2", "--tot=2",
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE
            )

            proc2 = await asyncio.create_subprocess_exec(
                "stdbuf", "-oL", "-eL", hcxdumptool,
                "-i", interface2, "-o", capture_file2,
                "--enable_status=15", f"--filterlist_ap={filter_file}",
                "--filtermode=2", "--tot=2",
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE
            )

            stop_event = asyncio.Event()
            log_queue = asyncio.Queue()

            async def monitor_handshake_dual():
                while not stop_event.is_set():
                    await asyncio.sleep(5)
                    for cap_file in (capture_file1, capture_file2):
                        try:
                            subprocess.run(
                                [hcxpcapngtool, "-o", temp_handshake, cap_file],
                                check=False, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
                            )
                            if os.path.exists(temp_handshake) and os.path.getsize(temp_handshake) > 0:
                                await log_queue.put(f"Handshake detected in {cap_file}. Terminating captures...")
                                proc1.terminate()
                                proc2.terminate()
                                return
                        except Exception as e:
                            await log_queue.put(f"Monitor error on {cap_file}: {e}")

            monitor_task = asyncio.create_task(monitor_handshake_dual())

            async def handle_stdout(proc, label):
                async for line in proc.stdout:
                    decoded = line.decode(errors="ignore").strip()
                    if is_relevant_line(decoded):
                        yield f"[{label}] {decoded}"

            stdout1 = handle_stdout(proc1, interface)
            stdout2 = handle_stdout(proc2, interface2)

            async def stream_output(*gens):
                gens = list(gens)
                tasks = {asyncio.create_task(gen.__anext__()): gen for gen in gens}
                while tasks:
                    done, _ = await asyncio.wait(tasks.keys(), return_when=asyncio.FIRST_COMPLETED)
                    for fut in done:
                        gen = tasks.pop(fut)
                        try:
                            line = fut.result()
                            yield line + "\n"
                            tasks[asyncio.create_task(gen.__anext__())] = gen
                        except StopAsyncIteration:
                            continue

            async for logline in stream_output(stdout1, stdout2):
                yield logline

            await proc1.wait()
            await proc2.wait()
            stop_event.set()
            await monitor_task

            while not log_queue.empty():
                yield log(await log_queue.get())

            yield log("Converting with hcxpcapngtool...")

            try:
                for fpath in (capture_file1, capture_file2):
                    subprocess.run(
                        [hcxpcapngtool, "-o", temp_handshake, fpath],
                        check=False, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
                    )

                if os.path.exists(temp_handshake) and os.path.getsize(temp_handshake) > 0:
                    with open(temp_handshake, "rb") as src:
                        new_data = src.read()

                    existing_data = b""
                    if os.path.exists(final_handshake):
                        with open(final_handshake, "rb") as f:
                            existing_data = f.read()

                    if new_data not in existing_data:
                        yield log("Unique handshake found. Appending to final files...")

                        with open(final_handshake, "ab") as dst:
                            dst.write(new_data)

                        yield log(f"Captured handshake for MAC {mac} on SSID '{ssid}' (channel {channel}), bytes={len(new_data)}")

                        parsed_handshakes = wifi_client.get_all_handshake_data()
                        wifi_client.handshake_store = {
                            hs['ap_mac'].lower(): hs
                            for hs in parsed_handshakes if 'ap_mac' in hs
                        }
                        yield log(f"Updated handshake store with {len(wifi_client.handshake_store)} entries.")
                        yield log("Handshake processing complete.")
                        break
                    else:
                        yield log("Duplicate handshake detected. Retrying...")
                else:
                    yield log("No handshake captured. Retrying...")

            except Exception as e:
                yield log(f"Conversion failed: {e}")

            finally:
                attempt += 1
                for fpath in (capture_file1, capture_file2, temp_handshake):
                    try:
                        if os.path.exists(fpath):
                            os.remove(fpath)
                    except Exception:
                        pass

        yield log("Resuming background capture...")
        wifi_client.resume_threads()


    return StreamingResponse(generate(), media_type="text/plain")

class HashCatRequest(BaseModel):
    argstring: str

def get_child_hashcat_pid(shell_pid: int) -> int | None:
    try:
        parent = psutil.Process(shell_pid)
        for child in parent.children(recursive=True):
            if "hashcat" in child.name().lower():
                return child.pid
    except psutil.NoSuchProcess:
        return None
    return None

@router.post("/hashcat")
async def run_hashcat(request: HashCatRequest):
    base_dir = "/tmp/wifi_capture"
    all_path = os.path.join(base_dir, "all_handshakes.22000")
    output_path = os.path.join(base_dir, "handshakes.22000")
    temp_path = os.path.join(base_dir, "filtered_handshakes.22000")

    # Read MAC address (if filter file exists)
    mac_path = os.path.join(base_dir, "filter.txt")
    mac_address = None
    if os.path.isfile(mac_path):
        with open(mac_path, "r") as f:
            mac_address = f.read().strip().replace(":", "").lower()

    # Step 1: Filter handshakes from all_handshakes.22000 into handshakes.22000
    if mac_address and os.path.isfile(all_path):
        try:
            with open(all_path, "r") as infile, open(temp_path, "w") as outfile:
                for line in infile:
                    if mac_address in line.lower():
                        outfile.write(line)
            shutil.move(temp_path, output_path)
        except Exception as e:
            return StreamingResponse(
                iter([f"[ERROR] Failed to filter handshakes: {e}\n"]),
                media_type="text/plain"
            )

    # Step 2: Deduplicate the final file before hashcat uses it
    args = shlex.split(request.argstring)
    input_file = next((arg for arg in args if arg.endswith((".22000", ".hccapx"))), None)

    if input_file and os.path.isfile(input_file):
        dedup_command = f"sort -u {shlex.quote(input_file)} -o {shlex.quote(input_file)}"
        dedup_process = await asyncio.create_subprocess_shell(
            dedup_command,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE
        )
        await dedup_process.communicate()

    # Step 3: Run hashcat
    command = f"stdbuf -oL -eL hashcat {request.argstring}"
    process = await asyncio.create_subprocess_shell(
        command,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
        preexec_fn=os.setsid
    )

    async def generate_output():
        yield f"[DEBUG] Started hashcat wrapper shell PID {process.pid}\n"
        hashcat_pid = None

        try:
            if not mac_address:
                while True:
                    line = await process.stdout.readline()
                    if not line:
                        break
                    yield line.decode(errors="ignore")
            else:
                while True:
                    line = await process.stdout.readline()
                    if not line:
                        break
                    decoded_line = line.decode(errors="ignore")
                    yield decoded_line

                    chunks = decoded_line.lower().replace(":", "").split()
                    for chunk in chunks:
                        if mac_address in chunk:
                            yield f"\n[INFO] MAC address {mac_address} found in output: {chunk}\n"
                            hashcat_pid = get_child_hashcat_pid(process.pid)
                            if hashcat_pid:
                                try:
                                    pgid = os.getpgid(hashcat_pid)
                                    os.killpg(pgid, signal.SIGKILL)
                                    yield f"[INFO] Sent SIGKILL to hashcat PID {hashcat_pid}, PGID {pgid}\n"
                                except Exception as e:
                                    yield f"[ERROR] Failed to kill hashcat: {e}\n"
                            else:
                                yield "[WARN] Could not find hashcat child process\n"
                            await process.wait()
                            return

            err = await process.stderr.read()
            if err:
                yield "\n[stderr]\n" + err.decode(errors="ignore")

        except Exception as e:
            yield f"[ERROR] Exception: {e}\n"
        finally:
            if process.returncode is None:
                try:
                    process.terminate()
                    await process.wait()
                except Exception:
                    pass

    return StreamingResponse(generate_output(), media_type="text/plain")

class RunNmapRequest(BaseModel):
    argstring: str

@router.post("/run_nmap")
@inject
async def run_nmap(
    request: RunNmapRequest,
    recon_client: ReconClientService = Depends(Provide[ApplicationContainer.recon_client]),
):
    argstring = request.argstring

    def check_network_connection(interface: str) -> str | None:
        """
        Returns the SSID the given interface is connected to, or None if not connected.
        """
        try:
            output = subprocess.check_output(["iw", "dev", interface, "link"]).decode()
            if "Not connected" in output:
                return None
            for line in output.splitlines():
                if "SSID:" in line:
                    return line.split("SSID:")[1].strip()
        except subprocess.CalledProcessError:
            return None
        except Exception:
            return None


    async def generate():
        def log(msg: str) -> str:
            return f"{msg}\n"

        yield log(f"[INFO] Running nmap with arguments: {argstring}")

        # Check if interface has a valid IP before scanning
        interface = "wlx788cb59e64e3"

        if interface:
            ip = check_network_connection(interface)
            if not ip:
                yield log(f"[ERROR] Network interface '{interface}' is not connected or has no IP address.")
                return
            yield log(f"[INFO] Network interface '{interface}' returns {ip} - proceeding with scan.")
        else:
            yield log("[WARNING] No interface specified to verify IP address.")

        # Continue with nmap execution...
        args = ["nmap"] + shlex.split(argstring)

        try:
            proc = await asyncio.create_subprocess_exec(
                *args,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.STDOUT
            )

            if not proc.stdout:
                yield log("[ERROR] Failed to capture output from nmap.")
                return

            async for line in proc.stdout:
                yield line.decode(errors="ignore")

            await proc.wait()

            if proc.returncode == 0:
                yield log("[INFO] nmap scan completed successfully.")
            else:
                yield log(f"[ERROR] nmap exited with return code {proc.returncode}.")

        except FileNotFoundError:
            yield log("[ERROR] nmap is not installed or not found in system path.")
        except Exception as e:
            yield log(f"[ERROR] Exception while running nmap: {e}")

    return StreamingResponse(generate(), media_type="text/plain")

def search_cve_rag(queries: List[str], min_score_threshold=0.7):
    """
    Search embedded CVE descriptions using semantic similarity for multiple queries.
    Returns all results with score >= 70%.
    """
    try:
        cve_path = "/app/data/cve_embeddings.npy"
        if not os.path.exists(cve_path):
            return []

        cve_db = np.load(cve_path, allow_pickle=True).item()
        model = SentenceTransformer('all-MiniLM-L6-v2')
        
        all_similarities = []
        
        # Process each query
        for query in queries:
            query_embedding = model.encode(query)
            
            for cve_id, info in cve_db.items():
                emb = info["embedding"]
                score = 1 - cosine(query_embedding, emb)
                all_similarities.append((cve_id, info, score, query))

        # Sort all results by score (descending)
        all_similarities.sort(key=lambda x: x[2], reverse=True)
        
        # Filter results with score >= 70% (0.7) - return ALL matches above threshold
        high_score_results = [result for result in all_similarities if result[2] >= min_score_threshold]

        return [
            {
                "id": str(cve_id),
                "title": str(info.get("title", "")),
                "description": str(info.get("description", "")),
                "cve_id": str(info.get("cve_id", "")),
                "host": str(info.get("host", "")),
                "port": str(info.get("port", "")),
                "service": str(info.get("service", "")),
                "version": str(info.get("version", "")),
                "state": str(info.get("state", "")),
                "latency": str(info.get("latency", "")),
                "score": float(round(score, 3)),
                "query": str(query)
            }
            for cve_id, info, score, query in high_score_results
        ]
    except Exception as e:
        return [{"error": str(e)}]

class SearchRequest(BaseModel):
    queries: List[str]

@router.post("/search")
async def search_module(request: SearchRequest):
    """
    Search CVE RAG DB for multiple queries using semantic similarity.
    Returns all matches with similarity score >= 70%.
    
    Args:
        request: SearchRequest containing list of queries
    
    Returns:
        JSON response with all matching CVEs above 70% similarity threshold
    """
    cve_results = search_cve_rag(request.queries, min_score_threshold=0.7)
    
    if not cve_results:
        return JSONResponse({
            "results": [],
            "count": 0,
            "queries": request.queries
        })
    
    # Filter out any error results
    valid_results = [r for r in cve_results if "error" not in r]
    
    return JSONResponse({
        "results": valid_results,
        "count": len(valid_results),
        "queries": request.queries
    })


# --- global state for persistent terminal ---
term_process: Optional[asyncio.subprocess.Process] = None
term_stdin: Optional[asyncio.StreamWriter] = None  # actually bytes writer from proc.stdin
term_stdout: Optional[asyncio.StreamReader] = None
term_lock = asyncio.Lock()

# sentinel strings (choose unlikely tokens)
CMD_START = "__CMD_START__"
CMD_RESULT_PREFIX = "__CMD_RESULT__="
CMD_END = "__CMD_END__"

# helper to (re)start persistent bash
async def start_terminal():
    global term_process, term_stdin, term_stdout
    # if already running and not exited, re-use it
    if term_process and term_process.returncode is None:
        return

    # spawn bash (no -i needed; bash will read commands from stdin and keep state)
    term_process = await asyncio.create_subprocess_exec(
        "bash",
        "--noprofile",
        "--norc",
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.STDOUT,
    )
    assert term_process.stdin is not None and term_process.stdout is not None
    term_stdin = term_process.stdin
    term_stdout = term_process.stdout

# helper to forcibly kill current terminal
async def kill_terminal():
    global term_process, term_stdin, term_stdout
    if term_process:
        try:
            term_process.kill()
        except Exception:
            pass
        try:
            await term_process.wait()
        except Exception:
            pass
    term_process = None
    term_stdin = None
    term_stdout = None
