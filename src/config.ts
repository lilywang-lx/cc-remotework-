import { readFileSync } from 'fs';
import { resolve } from 'path';
import type { QQConfig } from './qq-notifier.js';

export interface ProjectConfig {
  id: string;
  name: string;
  cwd: string;
}

export interface AppConfig {
  port: number;
  host: string;
  baseUrl: string;
  projects: ProjectConfig[];
  qq: QQConfig;
}

interface ProjectsJson {
  projects: ProjectConfig[];
  qq?: QQConfig;
}

export function loadConfig(): AppConfig {
  const projectsPath = resolve(process.cwd(), 'projects.json');
  const raw = JSON.parse(readFileSync(projectsPath, 'utf-8'));

  // 兼容旧格式（纯数组）和新格式（对象）
  let projects: ProjectConfig[];
  let qq: QQConfig;

  if (Array.isArray(raw)) {
    projects = raw;
    qq = { appId: '', clientSecret: '' };
  } else {
    const data = raw as ProjectsJson;
    projects = data.projects;
    qq = data.qq || { appId: '', clientSecret: '' };
  }

  const port = parseInt(process.env.PORT || '8000');
  const host = process.env.HOST || '0.0.0.0';
  const baseUrl = process.env.BASE_URL || `http://43.139.13.161:${port}`;

  return { port, host, baseUrl, projects, qq };
}
