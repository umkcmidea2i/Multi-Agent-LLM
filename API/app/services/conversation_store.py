class ConversationStore:
    def __init__(self):
        self._agent_to_messages = {}

    def set_messages(self, agent: str, messages):
        self._agent_to_messages[agent] = messages or []

    def get_messages(self, agent: str):
        return self._agent_to_messages.get(agent)


