"""Containers module."""

from dependency_injector import containers, providers
from app.services.chat import ChatService
from app.services.tools import ToolService
from app.services.wifi import WiFiService
from app.services.tasks import TaskService
from app.services.conversation_store import ConversationStore
class ApplicationContainer(containers.DeclarativeContainer):
    """Application container for dependency injection."""
    
    config = providers.Configuration(json_files=["./app/config.json"])

    wiring_config = containers.WiringConfiguration(
        packages=["app.routers"],
        modules=["app.routers.tools", "app.routers.chat", "app.routers.tasks"]
    )

    wifi_service = providers.Singleton(
        WiFiService,
        config=config.wifi
    )

    conversation_store = providers.Singleton(
        ConversationStore
    )

    tool_service = providers.Singleton(
        ToolService,
        config=config,
        wifi_service=wifi_service,
        conversation_store=conversation_store
    )

    chat_service = providers.Singleton(
        ChatService,
        config=config,
        tool_service=tool_service,
        conversation_store=conversation_store
    )

    task_service = providers.Singleton(
        TaskService,
        config=config,
        wifi_service=wifi_service,
    )


