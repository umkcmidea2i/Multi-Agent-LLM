#!/bin/bash
echo "127.0.0.1 $(hostname)" >> /etc/hostsz

# Start the web server
uvicorn app.main:app --host 0.0.0.0 --port 8000