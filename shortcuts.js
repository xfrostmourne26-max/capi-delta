// Gerenciador unificado de atalhos e keybindings do capi-delta.
// Compartilhado entre content.js e sidepanel.js para evitar redundância.
(() => {
  const STORAGE_KEY = 'capi_shortcuts_v1';

  const SHORTCUT_DEFINITIONS = [
    {
      id: 'toggleQuickBar',
      label: 'Painel Colar (SADE / CP)',
      description: 'Abre ou fecha o modal rápido de colagem (Colar só SADE / Colar SADE + CopomPlus).',
      defaultBinding: { alt: true, shift: true, ctrl: false, meta: false, code: 'Quote', key: "'" }
    },
    {
      id: 'toggleBindPanel',
      label: 'Painel Vincular Campos',
      description: 'Abre ou fecha o modal de vinculação automática e manual dos campos do SADE.',
      defaultBinding: { alt: true, shift: true, ctrl: false, meta: false, code: 'KeyV', key: 'V' }
    },
    {
      id: 'pasteSadeOnly',
      label: 'Colar só SADE',
      description: 'Cola apenas os dados do SADE antes do texto já existente na Descrição.',
      defaultBinding: { alt: true, shift: true, ctrl: false, meta: false, code: 'Digit1', key: '1' }
    },
    {
      id: 'pasteSadeCp',
      label: 'Colar SADE + CopomPlus',
      description: 'Cola os dados do SADE junto com o texto do CopomPlus na Descrição.',
      defaultBinding: { alt: true, shift: true, ctrl: false, meta: false, code: 'Digit2', key: '2' }
    },
    {
      id: 'toggleAssistant',
      label: 'Chat Capivara (IA)',
      description: 'Abre ou fecha o painel lateral do chat da capivara assistente.',
      defaultBinding: { alt: true, shift: true, ctrl: false, meta: false, code: 'KeyQ', key: 'Q' }
    }
  ];

  const MODIFIER_CODES = new Set([
    'ShiftLeft', 'ShiftRight',
    'AltLeft', 'AltRight',
    'ControlLeft', 'ControlRight',
    'MetaLeft', 'MetaRight'
  ]);

  function cloneBinding(b) {
    return {
      alt: Boolean(b?.alt),
      shift: Boolean(b?.shift),
      ctrl: Boolean(b?.ctrl),
      meta: Boolean(b?.meta),
      code: String(b?.code || ''),
      key: String(b?.key || '')
    };
  }

  function getDefaultMap() {
    const map = {};
    for (const def of SHORTCUT_DEFINITIONS) {
      map[def.id] = cloneBinding(def.defaultBinding);
    }
    return map;
  }

  function resolveShortcuts(stored) {
    const defaults = getDefaultMap();
    if (!stored || typeof stored !== 'object') return defaults;
    for (const def of SHORTCUT_DEFINITIONS) {
      const candidate = stored[def.id];
      if (candidate && typeof candidate === 'object' && (candidate.code || candidate.key)) {
        defaults[def.id] = cloneBinding(candidate);
      }
    }
    return defaults;
  }

  function prettyKeyName(binding) {
    if (!binding) return '';
    const code = binding.code || '';
    if (code === 'Quote' || binding.key === "'" || binding.key === '"') return "'";
    if (code.startsWith('Digit')) return code.slice(5);
    if (code.startsWith('Key')) return code.slice(3).toUpperCase();
    if (code === 'Space') return 'Space';
    if (code.startsWith('Arrow')) return code.slice(5);
    if (binding.key && binding.key.length === 1) return binding.key.toUpperCase();
    return binding.key || code;
  }

  function formatShortcut(binding) {
    if (!binding) return 'Não definido';
    const parts = [];
    if (binding.ctrl) parts.push('Ctrl');
    if (binding.alt) parts.push('Alt');
    if (binding.shift) parts.push('Shift');
    if (binding.meta) parts.push('Meta');
    const keyLabel = prettyKeyName(binding);
    if (keyLabel) parts.push(keyLabel);
    return parts.join(' + ');
  }

  function isSameBinding(a, b) {
    if (!a || !b) return false;
    return (
      Boolean(a.alt) === Boolean(b.alt) &&
      Boolean(a.shift) === Boolean(b.shift) &&
      Boolean(a.ctrl) === Boolean(b.ctrl) &&
      Boolean(a.meta) === Boolean(b.meta) &&
      (a.code === b.code || (a.key && b.key && a.key.toLowerCase() === b.key.toLowerCase()))
    );
  }

  function matchesEvent(e, binding) {
    if (!e || !binding) return false;
    if (Boolean(e.altKey) !== Boolean(binding.alt)) return false;
    if (Boolean(e.shiftKey) !== Boolean(binding.shift)) return false;
    if (Boolean(e.ctrlKey) !== Boolean(binding.ctrl)) return false;
    if (Boolean(e.metaKey) !== Boolean(binding.meta)) return false;

    // Suporte tanto para layout US (Quote) quanto teclado brasileiro ABNT2 (Backquote / '"' / "'")
    if (binding.code === 'Quote') {
      return (
        e.code === 'Quote' ||
        e.code === 'Backquote' ||
        e.key === "'" ||
        e.key === '"'
      );
    }

    if (binding.code && e.code === binding.code) return true;
    if (binding.key && e.key && e.key.toLowerCase() === binding.key.toLowerCase()) return true;
    return false;
  }

  function captureEventBinding(e) {
    if (!e || MODIFIER_CODES.has(e.code)) return null;
    if (!e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !/^F\d{1,2}$/.test(e.code)) {
      return { error: 'Use ao menos um modificador (Alt, Ctrl ou Shift) ou tecla F1-F12.' };
    }
    const isQuote = e.code === 'Quote' || e.key === "'" || e.key === '"';
    return {
      binding: {
        alt: Boolean(e.altKey),
        shift: Boolean(e.shiftKey),
        ctrl: Boolean(e.ctrlKey),
        meta: Boolean(e.metaKey),
        code: isQuote ? 'Quote' : (e.code || ''),
        key: isQuote ? "'" : (e.key && e.key.length === 1 ? e.key.toUpperCase() : (e.key || ''))
      }
    };
  }

  function loadShortcuts() {
    return new Promise((resolve) => {
      chrome.storage.local.get(STORAGE_KEY, (res) => {
        resolve(resolveShortcuts(res?.[STORAGE_KEY]));
      });
    });
  }

  function saveShortcuts(map) {
    const resolved = resolveShortcuts(map);
    return new Promise((resolve) => {
      chrome.storage.local.set({ [STORAGE_KEY]: resolved }, () => resolve(resolved));
    });
  }

  function resetAllShortcuts() {
    const defaults = getDefaultMap();
    return saveShortcuts(defaults);
  }

  async function resetSingleShortcut(id) {
    const def = SHORTCUT_DEFINITIONS.find((d) => d.id === id);
    if (!def) return loadShortcuts();
    const current = await loadShortcuts();
    current[id] = cloneBinding(def.defaultBinding);
    return saveShortcuts(current);
  }

  window.CapiShortcuts = {
    STORAGE_KEY,
    DEFINITIONS: SHORTCUT_DEFINITIONS,
    getDefaultMap,
    resolveShortcuts,
    formatShortcut,
    isSameBinding,
    matchesEvent,
    captureEventBinding,
    loadShortcuts,
    saveShortcuts,
    resetAllShortcuts,
    resetSingleShortcut
  };
})();