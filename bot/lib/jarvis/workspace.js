'use strict';
/**
 * JARVIS — PROJECT INTELLIGENCE & WORKSPACE ENGINE
 * Master System Instructions Section 5
 */

const fs = require('fs');
const path = require('path');

class ProjectWorkspaceEngine {
  constructor({ projectsDir = path.resolve(__dirname, '../../projects'), memorySystem = null, log = console } = {}) {
    this.projectsDir = projectsDir;
    this.memorySystem = memorySystem;
    this.log = log;
    fs.mkdirSync(this.projectsDir, { recursive: true });
  }

  getProjectPath(projectName) {
    const slug = String(projectName || '').toLowerCase().replace(/[^a-z0-9_-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'default-project';
    return path.join(this.projectsDir, slug);
  }

  projectExists(projectName) {
    const dir = this.getProjectPath(projectName);
    return fs.existsSync(dir) && fs.existsSync(path.join(dir, 'PROJECT.json'));
  }

  initWorkspace(projectName, { title, description, techStack = [], owner = require('../settings').ownerName() } = {}) {
    const dir = this.getProjectPath(projectName);
    fs.mkdirSync(dir, { recursive: true });

    const projectJsonPath = path.join(dir, 'PROJECT.json');
    let projectMeta = {};

    if (fs.existsSync(projectJsonPath)) {
      try {
        projectMeta = JSON.parse(fs.readFileSync(projectJsonPath, 'utf8'));
      } catch {
        projectMeta = {};
      }
    }

    projectMeta = {
      name: projectName,
      title: title || projectMeta.title || projectName,
      description: description || projectMeta.description || '',
      techStack: techStack.length ? techStack : (projectMeta.techStack || ['Node.js', 'HTML5', 'CSS3']),
      owner,
      status: projectMeta.status || 'ACTIVE',
      createdAt: projectMeta.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      version: projectMeta.version || '1.0.0',
    };
    fs.writeFileSync(projectJsonPath, JSON.stringify(projectMeta, null, 2), 'utf8');

    // SPEC.md
    const specPath = path.join(dir, 'SPEC.md');
    if (!fs.existsSync(specPath)) {
      fs.writeFileSync(
        specPath,
        `# ${projectMeta.title} — Texnik Topshiriq (SPEC)\n## 1. Loyiha Maqsadi\n${projectMeta.description || 'Loyiha maqsadi va talablari.'}\n\n## 2. Asosiy Funksional Talablar\n- [ ] Boshlang'ich arxitektura va modul sozlash\n- [ ] Asosiy foydalanuvchi interfeysi va logikasi\n- [ ] Avtomatlashtirilgan testlar va tekshiruv\n\n## 3. Qabul Mezonlari (Acceptance Criteria)\n- Xatolarsiz ishga tushishi\n- Clean Code va modullilik talablariga javob berishi\n`,
        'utf8'
      );
    }

    // ARCHITECTURE.md
    const archPath = path.join(dir, 'ARCHITECTURE.md');
    if (!fs.existsSync(archPath)) {
      fs.writeFileSync(
        archPath,
        `# ${projectMeta.title} — Arxitektura Hujjati\n## 1. Texnologik Stek\n${projectMeta.techStack.map((t) => `- ${t}`).join('\n')}\n\n## 2. Modullar Tuzilmasi\n- Modulli, SOLID qoidalariga asoslangan toza arxitektura.\n`,
        'utf8'
      );
    }

    // ROADMAP.md
    const roadmapPath = path.join(dir, 'ROADMAP.md');
    if (!fs.existsSync(roadmapPath)) {
      fs.writeFileSync(
        roadmapPath,
        `# ${projectMeta.title} — Rivojlanish Yo'l Xaritasi (Roadmap)\n- [x] Loyiha Workspace boshlandi (${new Date().toLocaleDateString()})\n- [ ] 1-bosqich: Prototip va baza logikasi\n- [ ] 2-bosqich: UI va integratsiya\n- [ ] 3-bosqich: QA testlar va release\n`,
        'utf8'
      );
    }

    // DECISIONS.md
    const adrPath = path.join(dir, 'DECISIONS.md');
    if (!fs.existsSync(adrPath)) {
      fs.writeFileSync(
        adrPath,
        `# ${projectMeta.title} — Arxitekturaviy Qarorlar (ADR)\n## ADR-001: Loyiha Boshlang'ich Steki\n- **Sana:** ${new Date().toISOString()}\n- **Qaror:** Loyiha uchun quyidagi stek tasdiqlandi: ${projectMeta.techStack.join(', ')}.\n`,
        'utf8'
      );
    }

    // TASKS.json
    const tasksPath = path.join(dir, 'TASKS.json');
    if (!fs.existsSync(tasksPath)) {
      const initialTasks = [
        { id: 'task-1', title: 'Loyiha arxitekturasi va spetsifikatsiyasi', status: 'COMPLETED', updatedAt: new Date().toISOString() },
        { id: 'task-2', title: 'Dastur kodini yozish va modullarni bog\'lash', status: 'PENDING', updatedAt: new Date().toISOString() },
        { id: 'task-3', title: 'QA sinov va verifikatsiya', status: 'PENDING', updatedAt: new Date().toISOString() }
      ];
      fs.writeFileSync(tasksPath, JSON.stringify(initialTasks, null, 2), 'utf8');
    }

    if (this.memorySystem) {
      this.memorySystem.setProjectMemory(projectName, {
        name: projectMeta.title,
        techStack: projectMeta.techStack,
        description: projectMeta.description,
        workspacePath: dir,
      });
    }

    return { projectName, workspaceDir: dir, meta: projectMeta };
  }

  retrieveContext(projectName) {
    const dir = this.getProjectPath(projectName);
    if (!fs.existsSync(dir)) return null;

    const context = { projectName, workspaceDir: dir, meta: {}, spec: '', architecture: '', decisions: '', tasks: [], files: [] };
    try {
      const pJson = path.join(dir, 'PROJECT.json');
      if (fs.existsSync(pJson)) context.meta = JSON.parse(fs.readFileSync(pJson, 'utf8'));
      const spec = path.join(dir, 'SPEC.md');
      if (fs.existsSync(spec)) context.spec = fs.readFileSync(spec, 'utf8');
      const arch = path.join(dir, 'ARCHITECTURE.md');
      if (fs.existsSync(arch)) context.architecture = fs.readFileSync(arch, 'utf8');
      const adr = path.join(dir, 'DECISIONS.md');
      if (fs.existsSync(adr)) context.decisions = fs.readFileSync(adr, 'utf8');
      const tasks = path.join(dir, 'TASKS.json');
      if (fs.existsSync(tasks)) context.tasks = JSON.parse(fs.readFileSync(tasks, 'utf8'));
      context.files = fs.readdirSync(dir).filter((f) => !f.startsWith('.'));
    } catch (err) {
      this.log.error?.(`retrieveContext error for ${projectName}:`, err.message);
    }
    return context;
  }
}

module.exports = { ProjectWorkspaceEngine };
