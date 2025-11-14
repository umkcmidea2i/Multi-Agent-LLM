FROM ardhf/ma-llm-libs-wifi:latest

EXPOSE 8000

COPY app/start.sh /app/start.sh
RUN chmod +x /app/start.sh

CMD ["/app/app/start.sh"]