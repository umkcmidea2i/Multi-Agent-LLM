from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.routers import chat, conversations, system_prompts, tools, tasks

from app.application_container import ApplicationContainer
import logging

def create_app() -> FastAPI:
    container = ApplicationContainer()
    
    app = FastAPI(title="My API")
    app.container = container
    app.include_router(chat.router, prefix="/chat")
    app.include_router(conversations.router, prefix="/conversations")
    app.include_router(system_prompts.router, prefix="/tasks")
    app.include_router(tools.router, prefix="/tools")
    app.include_router(tasks.router, prefix="/tasks")

    # Configure CORS
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    return app

app = create_app()

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("app.main:app", host="0.0.0.0", port=5000, reload=True)