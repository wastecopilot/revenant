# Revenant – Tech Stack

## Frontend
- **Vite** – build tool and dev server
- **React** – UI framework
- **TypeScript** – language (strict mode)
- **Tailwind CSS** – styling
- **Framer Motion** – animations and transitions

## Testing
- **Vitest** – unit and integration tests
- **fast-check** – property-based testing (every format parser must have property-based tests)

## Hosting
- **Firebase Hosting** – static deployment target

## Parsers
- Written in plain TypeScript with **no network calls**
- Must be pure functions: given bytes in, structured data out
- Must never log or print file contents

## Rules
- Never use third-party parsing libraries that phone home
- Pin all dependencies to exact versions
- Work economically: make small focused changes, keep replies short, do not re-read files already in context
