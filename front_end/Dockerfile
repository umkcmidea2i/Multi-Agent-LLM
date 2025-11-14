FROM node:18-alpine

WORKDIR /app

# Copy package files
COPY package.json package-lock.json* ./

# Install dependencies (using install instead of ci for better compatibility)
RUN npm install

# Copy the rest of the application
COPY . .

# Expose port
EXPOSE 3000

# Start the development server (use npx to ensure we use the locally installed Next.js)
CMD ["npm", "run", "dev"]