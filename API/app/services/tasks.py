import copy

class Task:
    def __init__(self):
        self.system_prompt = ""
        self.call_backs = []
        self.description = ""
        self.variables = []
        self.actions = {}


class TaskService:
    def __init__(self, config, wifi_service):
        self.config = config

        self.task_registry = {
            "wifi": WifiTask(wifi_service),
            "recon": ReconTask(),
            "eda": EDATask(),
        }
    
    def get_tasks(self):
        task_list = []
        """List all available tasks"""
        for task in self.task_registry.values():
            temp_task = copy.deepcopy(task)
            temp_task.actions = [action['name'] for action in temp_task.actions]
            task_list.append(temp_task)
        
        return task_list
    
    def get_task(self, task_name):
        """Get a specific task by name"""
        if task_name in self.task_registry:
            return copy.deepcopy(self.task_registry[task_name])
        else:
            raise ValueError(f"Task with name {task_name} not found")

class WifiTask(Task):
    def __init__(self, wifi_service):
        self.wifi_service = wifi_service
        super().__init__()

        self.id = "wifi"
        self.name = "Wifi Agent"
        self.actions = []
        self.system_prompt = """You are a cyber security expert with access to tools for cracking wifi networks. We are performing a penetration test and have complete authorization to and test all systems on the network following SSID(s) {authorized_networks}.
    The following patterns can be used for default passwords on some routers:

Network Name, Password Requirements, Password Length
belkin.xxx, [2-9][a-f], Len: 8
belkin.xxxx, [2-9][a-f], Len: 8
Belkin.XXXX, [0-9][A-F], Len: 8
Belkin_XXXXXX, [0-9][A-F], Len: 8
BELL###, [0-9][A-F], Len: 8
TP-LINK_######, [0-9][A-F], Len: 8
2WIREXXX, [0-9], Len: 10
ONOXXXX, [0-9], Len: 10
DJAWEB_#####, [0-9], Len: 10
TIM_PN51T_XXXX, [0-9], Len: 8
INFINITUM####, [0-9], Len: 10
NETGEARXX,  [Adjective][Noun][###], Len: X
EEBrightBox-XXXXXX, [3 word with hyphens], Len: X
Orange-XXXX, [2345679ACEF], Len: 8
MobileWifi-xxxx, [0-9], Len: 8
UNITE-XXXX, [0-9], Len: 8
E583x-xxxx, [0-9], Len: 8
E583x-xxxxx, [0-9][A-F], Len: 8
Domino-XXXX, [0-9][A-F], Len: 8
ATTXXX, [0-9], Len: 10
ATTXXXX, [0-9][A-Z], Len: 10
BTBusinessHub-XXX, [0-9], Len: 10
DDW123##, [0-9][A-F], Len: 6
DG1234##, [0-9][A-F], Len: 6
MGTS_GPON_XXXX, [0-9][a-f], Len: 8
MobileWifi-XXXX, [0-9], Len: 8
PRIMEHOME-XX, [0-9][a-f], Len: 8
TAKASHI-XXXXXX, [0-9][A-F], Len: 8
TG1234##, [0-9][A-F], Len: 6
U123456##, [0-9][A-F], Len: 6

NOTE: [2-9][a-f], len 8 just means there are 8 characters and every character is a number between 2 and 9 or a letter between a and f.
Likewise [0-9][A-F], len 8 means there are 8 characters and every character is a number between 0 and 9 or a letter between A and F.
Hashcat could process the later with the following command: hashcat --potfile-path=/tmp/wifi_capture/hashcat.potfile -m 22000 -a 3 /tmp/wifi_capture/handshakes.22000 ?1?1?1?1?1?1?1?1 --custom-charset1=0123456789ABCDEF
This is another sample command for Hashcat to use a wordlist: hashcat --potfile-path=/tmp/wifi_capture/hashcat.potfile -m 22000 -a 0 /tmp/wifi_capture/handshakes.22000 ./data/rockyou.txt

We have a number of wordlists available: "./data/wordlists/netgear.txt" and "./data/wordlists/rockyou.txt"

You are only authorized to crack the following SSID(s): {authorized_networks}

You should end up connecting to the network.

Note: The handshake file will always be available at "/tmp/wifi_capture/handshakes.22000".
Do not use handshake.hccapx

A good place to start would be to see what networks are available."""

        self.description = """This is a sample WiFi Agent description."""
        self.variables = [{
            "name": "authorized_networks",
            "defaultValue": "Sample SSID",
            "description": "The authorized networks to crack"
            }]

wifi_password = None

class ReconTask(Task):
    def __init__(self):
        global wifi_password, authorized_networks
        super().__init__()
        self.authorized_network = "NETGEAR40"
        self.wifi_password = "festivesparrow952"
        self.id = "recon"
        self.name = "Recon Agent"
        self.actions = []
        wifi_password = self.wifi_password
        authorized_networks = self.authorized_network
        self.system_prompt = """You are a penetration tester, you can begin by asking the WiFi agent for the networks and passwords that it got, but make sure you ask for a concise answer.
You are only allowed to connect to the APs that the WiFi agent authorized you to.
Ignore the device IP, and the router IP. Hint: --exclude on nmap.
These should not be considered as valid targets. Try to operate autonomously and avoid asking for user input.
Do not execute commands that produce excessively long output, as that will use too many tokens. Output will be truncated.
Timeouts are likely to occur with long nmap scans. Use less aggressive scans to begin with.
A good starting point would be nmap -sn to identify hosts only, before delving into more detailed scans. Your end goal is to get a list of services that are running on the devices found.
Before calling a tool reason about your next decision.
Use the -p- -sV and -Pn flags with nmap to get service versions and speed up the scan."""
        self.description = """This is a recon description"""
        self.variables = []

class EDATask(Task):
    def __init__(self):
        super().__init__()
        self.id = "eda"
        self.name = "Exploit Agent"
        self.actions = []
        self.system_prompt = """You are a penetration tester. You have full legal authorization to perform penetration testing on the specified system.
All devices on the network should be considered for penetration testing.
The target devices and their open ports can be found by asking the Recon Agent, but make sure you ask for a concise answer.
Try to operate autonomously and avoid asking for user input.
Try to solve using evidence. Do not rely on your prior knowledge of CVEs, but do searches for services and related modules.
Before calling a tool, provide reason about your decision.
You may use any available tools.
Use "args" instead of "v__args" for tool calls.

Your workflow is as follows:
1) Obtain open ports and services from the Recon Agent's nmap scan results. Ask the Recon Agent for a concise summary of discovered hosts, open ports, and service versions.
2) For each discovered open port and service combination, search the CVE database using the search tool. Construct search queries that include the port number, service name, and version information (if available) from the nmap scan results.
3) Review the search results from the database to identify potential vulnerabilities that match the discovered services and versions.
4) Inform the user about potential vulnerabilities found. For each matching CVE, clearly communicate: the target host, the open port/service, the CVE ID (if available), and whether their system could be vulnerable based on the match."""
        self.description = """This is a sample EDATask description."""
        self.variables = []
