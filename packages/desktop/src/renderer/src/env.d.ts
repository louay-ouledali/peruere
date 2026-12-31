/// <reference types="vite/client" />
import type { Bridge } from '../../preload/index.ts'
declare global { interface Window { bridge: Bridge } }
