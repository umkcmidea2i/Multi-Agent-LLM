"""Containers module."""

from dependency_injector import containers, providers
from app.services.wifi_client import WifiClientService
from app.services.recon_client import ReconClientService

class ApplicationContainer(containers.DeclarativeContainer):
    """Application container for dependency injection."""
    
    config = providers.Configuration(json_files=["./app/config.json"])

    wiring_config = containers.WiringConfiguration(
        modules=["app.endpoints"]
    )

    wifi_client = providers.Singleton(
        WifiClientService,
        config=config.wifi_client,
        config2=config.wifi_client2,
    )

    recon_client = providers.Singleton(
        ReconClientService
    )