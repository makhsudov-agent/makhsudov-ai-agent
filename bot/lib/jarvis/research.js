'use strict';
/**
 * JARVIS — RESEARCH & KNOWLEDGE ACQUISITION ENGINE
 * Master System Instructions Section 8
 */

class TechnicalResearchEngine {
  constructor({ log = console } = {}) {
    this.log = log;
    this.authoritativeDomains = [
      'docs.python.org',
      'fastapi.tiangolo.com',
      'docs.djangoproject.com',
      'nodejs.org',
      'developer.mozilla.org',
      'www.postgresql.org',
      'github.com',
      'modelcontextprotocol.io',
      'ai.google.dev',
    ];
  }

  isAuthoritative(url) {
    if (!url) return false;
    return this.authoritativeDomains.some((d) => url.toLowerCase().includes(d));
  }

  async conductResearch({ objective, techStack = [], sources = [] }) {
    this.log.info?.(`[JARVIS Research] Tadqiqot boshlandi: "${objective}"`);

    const evaluatedSources = sources.map((s) => ({
      url: s.url || s,
      title: s.title || 'Hujjat',
      isOfficial: this.isAuthoritative(s.url || s),
      versionChecked: s.version || 'LATEST',
    }));

    return {
      objective,
      techStack,
      timestamp: new Date().toISOString(),
      sources: evaluatedSources,
      alternativesCompared: [],
      conclusions: [],
      verified: evaluatedSources.some((s) => s.isOfficial),
    };
  }
}

module.exports = { TechnicalResearchEngine };
