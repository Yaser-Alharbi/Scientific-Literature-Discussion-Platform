// npm run dev: starts the backend and the frontend in this terminal. Ctrl+C stops both.
import { spawn } from 'node:child_process';

spawn('python', ['manage.py', 'runserver'], { cwd: 'backend', stdio: 'inherit' });
spawn('npm run dev', { cwd: 'frontend', stdio: 'inherit', shell: true });
