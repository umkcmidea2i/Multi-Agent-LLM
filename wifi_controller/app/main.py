from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.containers.application_container import ApplicationContainer

import app.endpoints as endpoints

container = ApplicationContainer()
app = FastAPI()
container.wifi_client()
app.container = container
app.include_router(endpoints.router)

# Configure CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # In production, replace with specific origins
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/")
async def read_root():
    return {"message": "Hello, world!"}
