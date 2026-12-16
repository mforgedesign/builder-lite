const crypto = require('node:crypto');

const VERTICAL_SCHEMA = 'builder.vertical/v1';
const DEFAULT_MODE = 'convidados';
const COUPLE_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VERTICAL_ACTIONS = Object.freeze([
    { tipoAcao: 'Link', titulo: 'Como chegar', icone: 'fa-solid fa-location-dot', conteudo: '' },
    { tipoAcao: 'PopupHtml', titulo: 'Informações', icone: 'fa-solid fa-circle-info', conteudo: '' },
    { tipoAcao: 'PopupImagem', titulo: 'Imagem', icone: 'fa-solid fa-image', conteudo: '' },
    { tipoAcao: 'Galeria', titulo: 'Galeria', icone: 'fa-solid fa-images', conteudo: '' },
    { tipoAcao: 'RSVP', titulo: 'Confirmar presença', icone: 'fa-solid fa-check', conteudo: '' },
    { tipoAcao: 'RSVPDatabase', titulo: 'Lista de confirmações', icone: 'fa-solid fa-clipboard-check', conteudo: '' },
    { tipoAcao: 'GiftListIntelligent', titulo: 'Lista de presentes', icone: 'fa-solid fa-gifts', conteudo: '' }
]);

const DEFAULT_THEME = Object.freeze({
    background: '#f8f2ee',
    surface: '#fffaf7',
    text: '#413b3a',
    muted: '#7a6d69',
    accent: '#a86b68',
    accentSoft: '#ead3cd',
    headingFont: 'Cormorant Garamond',
    bodyFont: 'Montserrat',
    scriptFont: 'Pinyon Script'
});

function clone(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function hashId(prefix, input) {
    return `${prefix}${crypto.createHash('sha256').update(String(input || '')).digest('hex').slice(0, 12)}`;
}

function slugify(value, fallback = 'casal') {
    const normalized = String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .replace(/-{2,}/g, '-');
    return normalized || fallback;
}

function assertSafeCoupleSlug(value) {
    const slug = String(value || '').trim().toLowerCase();
    if (!COUPLE_SLUG_PATTERN.test(slug) || slug.includes('..') || slug.includes('/') || slug.includes('\\')) {
        const error = new Error('O slug do casal precisa conter apenas letras minúsculas, números e hífens.');
        error.code = 'VERTICAL_COUPLE_SLUG_INVALID';
        error.status = 400;
        throw error;
    }
    return slug;
}

function uniqueCoupleSlug(candidate, used) {
    const base = assertSafeCoupleSlug(slugify(candidate, 'casal'));
    let slug = base;
    let index = 2;
    while (used.has(slug)) slug = `${base}-${index++}`;
    used.add(slug);
    return slug;
}

function normalizeCouples(couples, options = {}) {
    const input = Array.isArray(couples) ? couples : [];
    const usedSlugs = new Set();
    const usedIds = new Set();
    return input.map((item, index) => {
        const source = item && typeof item === 'object' ? item : {};
        const idCandidate = String(source.id || '').trim();
        let id = idCandidate || hashId('couple_', `${options.slug || ''}:${index}:${source.nome || source.name || ''}`);
        if (usedIds.has(id)) id = hashId('couple_', `${id}:${index}`);
        usedIds.add(id);
        const name = String(source.name || source.nome || '').trim() || `Casal ${index + 1}`;
        const hasExplicitSlug = Object.prototype.hasOwnProperty.call(source, 'slug') && String(source.slug || '').trim();
        let slug;
        if (hasExplicitSlug) {
            slug = assertSafeCoupleSlug(source.slug);
            if (usedSlugs.has(slug)) {
                const error = new Error(`Slug de casal duplicado: ${slug}.`);
                error.code = 'VERTICAL_COUPLE_SLUG_COLLISION';
                error.status = 409;
                throw error;
            }
            usedSlugs.add(slug);
        } else {
            slug = uniqueCoupleSlug(name || id, usedSlugs);
        }
        return {
            id,
            name,
            slug,
            personA: String(source.personA || '').trim(),
            personB: String(source.personB || '').trim(),
            note: String(source.note || '').trim()
        };
    });
}

function stableSectionId(section, index) {
    const candidate = String(section?.id || '').trim();
    return candidate || hashId('section_', `${section?.type || 'custom'}:${index}:${section?.title || ''}`);
}

function normalizeSections(sections) {
    const input = Array.isArray(sections) ? sections : [];
    const used = new Set();
    return input.map((item, index) => {
        const source = item && typeof item === 'object' ? item : {};
        let id = stableSectionId(source, index);
        if (used.has(id)) id = hashId('section_', `${id}:${index}`);
        used.add(id);
        const style = source.style && typeof source.style === 'object' ? source.style : {};
        const image = source.image && typeof source.image === 'object' ? source.image : null;
        return {
            id,
            type: String(source.type || 'custom').trim() || 'custom',
            title: String(source.title || '').trim(),
            text: String(source.text || '').trim(),
            icon: String(source.icon || '').trim(),
            href: String(source.href || '').trim(),
            style: {
                background: String(style.background || '').trim(),
                color: String(style.color || '').trim(),
                fontFamily: String(style.fontFamily || '').trim(),
                textAlign: ['left', 'center', 'right'].includes(style.textAlign) ? style.textAlign : 'center'
            },
            image: image && normalizeVerticalAssetPath(image.src)
                ? {
                    src: normalizeVerticalAssetPath(image.src),
                    x: clampNumber(image.x, 0, 100, 50),
                    y: clampNumber(image.y, 0, 100, 50),
                    width: clampNumber(image.width, 5, 100, 100),
                    height: clampNumber(image.height, 5, 100, 100),
                    rotation: clampNumber(image.rotation, -180, 180, 0),
                    fit: image.fit === 'contain' ? 'contain' : 'cover'
                }
                : null
        };
    });
}

function clampNumber(value, min, max, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

function normalizeVerticalAssetPath(value) {
    const clean = String(value || '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
    if (!clean) return '';
    const segments = clean.split('/').filter(Boolean);
    if (segments.some(segment => segment === '.' || segment === '..' || /[\0<>"'`]/.test(segment))) return '';
    if (segments[0] !== 'assets') return '';
    return segments.join('/');
}

function normalizeVerticalActions(buttons) {
    const source = Array.isArray(buttons) && buttons.length ? buttons : VERTICAL_ACTIONS;
    return source.map((item, index) => {
        const button = item && typeof item === 'object' ? item : {};
        return {
            ...clone(button),
            id: String(button.id || '').trim() || hashId('vertical_button_', `${button.tipoAcao || 'action'}:${index}`),
            tipoAcao: String(button.tipoAcao || 'Link').trim(),
            tipoVisual: String(button.tipoVisual || 'css').trim(),
            titulo: String(button.titulo || `Ação ${index + 1}`).trim(),
            icone: String(button.icone || 'fa-solid fa-circle').trim(),
            conteudo: typeof button.conteudo === 'string' ? button.conteudo : '',
            destino: String(button.destino || '').trim(),
            ...(button.rsvpConfig && typeof button.rsvpConfig === 'object' ? { rsvpConfig: clone(button.rsvpConfig) } : {})
        };
    });
}

function createVerticalInviteConfig(options = {}) {
    const mode = options.mode === 'padrinhos' ? 'padrinhos' : DEFAULT_MODE;
    const slug = String(options.slug || 'convite-especial').trim();
    const couples = normalizeCouples(options.couples || (mode === 'padrinhos'
        ? [{ name: 'Pessoa 1 & Pessoa 2' }]
        : []), { slug });
    const sections = [
        {
            id: 'section_hero',
            type: 'hero',
            title: 'Um momento especial',
            text: 'Você está convidado para celebrar conosco.',
            icon: 'fa-solid fa-sparkles',
            style: { textAlign: 'center' },
            image: null
        },
        {
            id: 'section_message',
            type: 'custom',
            title: 'Com carinho',
            text: 'Preparamos cada detalhe para compartilhar este dia com pessoas queridas.',
            icon: 'fa-solid fa-heart',
            style: { textAlign: 'center' },
            image: null
        },
        {
            id: 'section_date',
            type: 'date',
            title: 'Data e horário',
            text: 'Escolha esta seção para informar quando a celebração acontecerá.',
            icon: 'fa-solid fa-calendar-days',
            style: { textAlign: 'center' },
            image: null
        },
        {
            id: 'section_location',
            type: 'location',
            title: 'Local',
            text: 'Adicione endereço, mapa ou outro destino nos controles desta seção.',
            icon: 'fa-solid fa-location-dot',
            style: { textAlign: 'center' },
            image: null
        },
        ...(mode === 'padrinhos' ? [{
            id: 'section_couples',
            type: 'couples',
            title: 'Pessoas especiais',
            text: 'Cada casal possui uma página individual com slug estável.',
            icon: 'fa-solid fa-people-group',
            style: { textAlign: 'center' },
            image: null
        }] : []),
        {
            id: 'section_actions',
            type: 'actions',
            title: 'Ações do convite',
            text: 'Use os mesmos tipos de ação disponíveis no Builder.',
            icon: 'fa-solid fa-hand-pointer',
            style: { textAlign: 'center' },
            image: null
        }
    ];
    const config = {
        productType: 'convite',
        evento: { tipo: 'convite', nome: '', idade: '', data: '', hora: '', endereco: '' },
        convite: {
            paletaCores: '',
            tema: 'editorial floral',
            musica: '',
            tipoAbertura: 'nenhuma',
            particulasAbertura: false,
            slug,
            seo: {
                pageTitle: 'Convite especial',
                ogTitle: 'Você recebeu um convite especial!',
                ogDescription: 'Um convite criado com carinho.'
            },
            vertical: {
                schemaVersion: VERTICAL_SCHEMA,
                mode,
                theme: clone(DEFAULT_THEME),
                sections,
                couples,
                currentCoupleId: null
            }
        },
        assets: { capa: '', folhaVazia: '', folhaPreenchida: '', musica: '', aberturaSlides: [], fotos: [] },
        botoes: normalizeVerticalActions(options.buttons),
        config: { exibirMarcaDagua: false, cronometro: false, buttonColor: DEFAULT_THEME.accent, buttonSize: 1, isButtonFilled: false }
    };
    return config;
}

function normalizeVerticalConfig(config, options = {}) {
    const next = clone(config || {});
    next.productType = next.productType || 'convite';
    next.evento = next.evento && typeof next.evento === 'object' ? next.evento : {};
    next.convite = next.convite && typeof next.convite === 'object' ? next.convite : {};
    next.convite.slug = String(next.convite.slug || options.slug || 'convite-especial').trim();
    const source = next.convite.vertical && typeof next.convite.vertical === 'object'
        ? next.convite.vertical
        : createVerticalInviteConfig({ slug: next.convite.slug }).convite.vertical;
    const mode = source.mode === 'padrinhos' ? 'padrinhos' : DEFAULT_MODE;
    next.convite.vertical = {
        schemaVersion: VERTICAL_SCHEMA,
        mode,
        theme: { ...DEFAULT_THEME, ...(source.theme && typeof source.theme === 'object' ? source.theme : {}) },
        sections: normalizeSections(source.sections),
        couples: normalizeCouples(source.couples, { slug: next.convite.slug }),
        currentCoupleId: source.currentCoupleId ? String(source.currentCoupleId) : null
    };
    next.botoes = normalizeVerticalActions(next.botoes);
    return next;
}

function validateVerticalConfig(config) {
    const vertical = config?.convite?.vertical;
    if (!vertical || vertical.schemaVersion !== VERTICAL_SCHEMA) {
        const error = new Error('Configuração vertical ausente ou incompatível.');
        error.code = 'VERTICAL_CONFIG_INVALID';
        error.status = 400;
        throw error;
    }
    const couples = normalizeCouples(vertical.couples, { slug: config?.convite?.slug });
    const seen = new Set();
    for (const couple of couples) {
        assertSafeCoupleSlug(couple.slug);
        if (seen.has(couple.slug)) {
            const error = new Error(`Slug de casal duplicado: ${couple.slug}.`);
            error.code = 'VERTICAL_COUPLE_SLUG_COLLISION';
            error.status = 409;
            throw error;
        }
        seen.add(couple.slug);
    }
    return true;
}

function cssToken(value, fallback) {
    const text = String(value || '').trim();
    if (!text || /[<>"'`;{}]/.test(text)) return fallback;
    return text.slice(0, 160);
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function escapeScriptJson(value) {
    return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

function resolveAsset(src, assetPrefix = '') {
    const clean = normalizeVerticalAssetPath(src);
    if (!clean) return '';
    return `${assetPrefix}${clean}`;
}

function buildPublicVerticalConfig(config) {
    const next = clone(config);
    if (next?.convite?.vertical) {
        next.convite.vertical.couples = [];
        next.convite.vertical.currentCoupleId = null;
        next.convite.vertical.sections = (next.convite.vertical.sections || [])
            .filter(section => section.type !== 'couples');
    }
    return next;
}

function prefixConfigAssetPaths(value, prefix) {
    if (!prefix) return value;
    if (typeof value === 'string' && value.startsWith('assets/')) return `${prefix}${value}`;
    if (Array.isArray(value)) return value.map(item => prefixConfigAssetPaths(item, prefix));
    if (value && typeof value === 'object') {
        for (const key of Object.keys(value)) value[key] = prefixConfigAssetPaths(value[key], prefix);
    }
    return value;
}

function renderSection(section, context) {
    const { config, couple, assetPrefix } = context;
    const theme = config.convite.vertical.theme;
    const style = section.style || {};
    const image = section.image?.src ? `<div class="vertical-section-image" style="left:${section.image.x}%;top:${section.image.y}%;width:${section.image.width}%;height:${section.image.height}%;transform:translate(-50%,-50%) rotate(${section.image.rotation}deg)"><img src="${escapeHtml(resolveAsset(section.image.src, assetPrefix))}" alt="${escapeHtml(section.title || 'Imagem do convite')}" style="object-position:50% 50%;width:100%;height:100%;object-fit:${section.image.fit};"></div>` : '';
    const heading = section.title ? `<h2>${escapeHtml(section.title)}</h2>` : '';
    const icon = section.icon ? `<span class="vertical-section-icon" aria-hidden="true"><i class="${escapeHtml(section.icon)}"></i></span>` : '';
    const text = section.text ? `<p>${escapeHtml(section.text)}</p>` : '';
    const sectionStyle = `background:${cssToken(style.background, 'var(--surface)')};color:${cssToken(style.color, 'var(--text)')};text-align:${style.textAlign || 'center'};font-family:${cssToken(style.fontFamily, 'var(--body-font)')};`;
    let body = `${icon}${heading}${text}${image}`;
    if (section.type === 'hero') {
        const coupleName = couple?.name ? `<p class="vertical-couple-name">${escapeHtml(couple.name)}</p>` : '';
        body = `${icon}<p class="vertical-kicker">Convite especial</p>${coupleName}${heading || '<h1>Um momento especial</h1>'}${text}${image}`;
    } else if (section.type === 'date') {
        body += `<div class="vertical-detail"><strong>${escapeHtml(config.evento?.data || 'Data a definir')}</strong><span>${escapeHtml(config.evento?.hora || 'Horário a definir')}</span></div>`;
    } else if (section.type === 'location') {
        body += `<div class="vertical-detail"><strong>${escapeHtml(config.evento?.endereco || 'Local a definir')}</strong>${section.href ? `<a href="${escapeHtml(section.href)}" target="_blank" rel="noreferrer">Abrir destino</a>` : ''}</div>`;
    } else if (section.type === 'couples') {
        const couples = Array.isArray(config.convite.vertical.couples) ? config.convite.vertical.couples : [];
        const list = couple ? [couple] : couples;
        body += `<div class="vertical-couple-list">${list.map(item => `<a class="vertical-couple-card" href="/evento/${encodeURIComponent(item.slug)}/"><span>${escapeHtml(item.name)}</span><small>${escapeHtml(item.note || 'Ver página individual')}</small></a>`).join('')}</div>`;
    } else if (section.type === 'actions') {
        body += `<div class="vertical-actions">${normalizeVerticalActions(config.botoes).map(button => `<button type="button" class="vertical-action" data-builder-action="${escapeHtml(button.tipoAcao)}" data-builder-button-id="${escapeHtml(button.id)}" data-builder-destination="${escapeHtml(button.destino || button.conteudo)}"><i class="${escapeHtml(button.icone)}"></i><span>${escapeHtml(button.titulo)}</span></button>`).join('')}</div>`;
    }
    return `<section class="vertical-section vertical-section-${escapeHtml(section.type)}" data-section-id="${escapeHtml(section.id)}" style="${sectionStyle}">${body}</section>`;
}

function renderVerticalInviteHtml(inputConfig, options = {}) {
    const normalizedConfig = normalizeVerticalConfig(inputConfig, { slug: options.slug });
    const config = options.publicRoot ? buildPublicVerticalConfig(normalizedConfig) : normalizedConfig;
    validateVerticalConfig(config);
    const vertical = config.convite.vertical;
    const couple = options.coupleId
        ? vertical.couples.find(item => item.id === String(options.coupleId)) || null
        : null;
    const assetPrefix = String(options.assetPrefix || '');
    const theme = vertical.theme;
    const bodySections = vertical.sections
        .filter(section => !(couple && section.type === 'couples' && vertical.mode === 'padrinhos'))
        .map(section => renderSection(section, { config, couple, assetPrefix }))
        .join('');
    const title = couple?.name || config.evento?.nome || 'Convite especial';
    const runtimeConfig = couple
        ? normalizeVerticalConfig({ ...config, convite: { ...config.convite, vertical: { ...vertical, couples: [couple], currentCoupleId: couple.id } } })
        : config;
    return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta property="og:title" content="${escapeHtml(config.convite?.seo?.ogTitle || title)}">
<meta property="og:description" content="${escapeHtml(config.convite?.seo?.ogDescription || 'Um convite especial.')}">
${options.baseHref ? `<base href="${escapeHtml(options.baseHref)}">` : ''}
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@400;500;600;700&family=Montserrat:wght@400;500;600&family=Pinyon+Script&display=swap" rel="stylesheet">
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.0/css/all.min.css">
<style>
:root{--background:${cssToken(theme.background, DEFAULT_THEME.background)};--surface:${cssToken(theme.surface, DEFAULT_THEME.surface)};--text:${cssToken(theme.text, DEFAULT_THEME.text)};--muted:${cssToken(theme.muted, DEFAULT_THEME.muted)};--accent:${cssToken(theme.accent, DEFAULT_THEME.accent)};--accent-soft:${cssToken(theme.accentSoft, DEFAULT_THEME.accentSoft)};--heading-font:${cssToken(theme.headingFont, DEFAULT_THEME.headingFont)},serif;--body-font:${cssToken(theme.bodyFont, DEFAULT_THEME.bodyFont)},sans-serif;--script-font:${cssToken(theme.scriptFont, DEFAULT_THEME.scriptFont)},cursive}
*{box-sizing:border-box}body{margin:0;background:var(--background);color:var(--text);font-family:var(--body-font);-webkit-font-smoothing:antialiased}.vertical-invite{width:min(100%,560px);margin:0 auto;padding:36px 18px 56px;display:grid;gap:18px;position:relative;overflow:hidden}.vertical-invite:before,.vertical-invite:after{content:"";position:absolute;border-radius:50%;pointer-events:none;filter:blur(2px);opacity:.5}.vertical-invite:before{width:260px;height:260px;left:-150px;top:-100px;background:radial-gradient(circle,var(--accent-soft),transparent 68%)}.vertical-invite:after{width:240px;height:240px;right:-130px;bottom:50px;background:radial-gradient(circle,var(--accent-soft),transparent 68%)}.vertical-section{position:relative;z-index:1;min-height:150px;border:1px solid color-mix(in srgb,var(--accent) 18%,transparent);border-radius:24px;padding:24px 20px;box-shadow:0 12px 34px color-mix(in srgb,var(--accent) 10%,transparent);backdrop-filter:blur(8px);overflow:hidden}.vertical-section h1,.vertical-section h2{font-family:var(--heading-font);font-weight:600;letter-spacing:.02em;margin:8px 0 10px}.vertical-section h1{font-size:clamp(2.3rem,10vw,4rem);line-height:.98}.vertical-section h2{font-size:clamp(1.55rem,7vw,2.3rem)}.vertical-section p{line-height:1.65;color:var(--muted);margin:8px 0}.vertical-kicker{font:1.8rem var(--script-font);color:var(--accent)!important;margin:0!important}.vertical-couple-name{font:600 1.25rem var(--heading-font);color:var(--text)!important;margin:8px 0 0!important}.vertical-section-icon{display:inline-grid;place-items:center;width:42px;height:42px;border-radius:50%;background:var(--accent-soft);color:var(--accent);font-size:1.05rem}.vertical-detail{display:grid;gap:5px;margin-top:16px;padding-top:14px;border-top:1px solid color-mix(in srgb,var(--accent) 25%,transparent)}.vertical-detail strong{font:600 1.25rem var(--heading-font)}.vertical-detail span,.vertical-detail a{color:var(--accent);text-decoration:none}.vertical-section-image{position:absolute;z-index:0;overflow:hidden;border-radius:18px;display:grid;place-items:center;pointer-events:none}.vertical-section-image img{display:block;max-width:100%;object-position:center}.vertical-section>*:not(.vertical-section-image){position:relative;z-index:1}.vertical-couple-list{display:grid;gap:10px;margin-top:18px}.vertical-couple-card{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:13px 15px;border-radius:16px;background:color-mix(in srgb,var(--surface) 80%,var(--accent-soft));color:var(--text);text-decoration:none}.vertical-couple-card span{font-family:var(--heading-font);font-size:1.2rem}.vertical-couple-card small{color:var(--muted)}.vertical-actions{display:grid;grid-template-columns:repeat(auto-fit,minmax(128px,1fr));gap:10px;margin-top:18px}.vertical-action{border:1px solid var(--accent);border-radius:999px;background:var(--accent);color:#fff;padding:12px 10px;display:flex;gap:8px;align-items:center;justify-content:center;font:500 .78rem var(--body-font);cursor:pointer}.vertical-action:hover{filter:brightness(.95);transform:translateY(-1px)}.vertical-action i{font-size:.9rem}.vertical-runtime-overlay{position:fixed;z-index:99;inset:0;display:grid;place-items:center;padding:18px;background:#1e171780}.vertical-runtime-dialog{width:min(100%,560px);max-height:90vh;overflow:auto;border-radius:22px;background:var(--surface);padding:22px;color:var(--text);box-shadow:0 20px 80px #0008;position:relative}.vertical-runtime-dialog h2{font:600 1.7rem var(--heading-font);margin:0 36px 15px 0}.vertical-runtime-content{color:var(--muted);line-height:1.6}.vertical-runtime-close{position:absolute;right:13px;top:10px;border:0;background:transparent;color:var(--muted);font-size:1.8rem;cursor:pointer}@media(min-width:700px){body{padding:28px 0}.vertical-invite{background:color-mix(in srgb,var(--surface) 80%,transparent);border-radius:32px;box-shadow:0 18px 80px #00000012}}
</style>
</head>
<body><main class="vertical-invite" data-vertical-schema="${VERTICAL_SCHEMA}" data-couple-id="${escapeHtml(couple?.id || '')}">${bodySections}</main>
<script>window.config=${escapeScriptJson(runtimeConfig)};window.__verticalInviteConfig__=window.config;function verticalOverlay(content,title){var old=document.querySelector('.vertical-runtime-overlay');if(old)old.remove();var wrap=document.createElement('div');wrap.className='vertical-runtime-overlay';wrap.innerHTML='<div class="vertical-runtime-dialog"><button type="button" class="vertical-runtime-close" aria-label="Fechar">×</button><h2></h2><div class="vertical-runtime-content"></div></div>';wrap.querySelector('h2').textContent=title||'Ação do convite';wrap.querySelector('.vertical-runtime-content').innerHTML=content||'<p>Esta ação será carregada pelo recurso configurado no Builder.</p>';wrap.querySelector('.vertical-runtime-close').onclick=function(){wrap.remove();};wrap.onclick=function(event){if(event.target===wrap)wrap.remove();};document.body.appendChild(wrap);return wrap;}function verticalSnippet(content,title){var wrap=verticalOverlay('',title);var frame=document.createElement('iframe');frame.setAttribute('sandbox','allow-scripts allow-forms allow-popups');frame.setAttribute('referrerpolicy','no-referrer');frame.style.cssText='width:100%;min-height:320px;border:0;border-radius:14px;background:#fff';frame.srcdoc=String(content||'<p>Ação sem conteúdo configurado.</p>');wrap.querySelector('.vertical-runtime-content').appendChild(frame);return wrap;}function verticalAsset(path){var value=String(path||'');if(!value)return '';if(/^(https?:|data:|blob:|\/)/i.test(value))return value;return String(window.__verticalAssetPrefix__||'')+value;}function verticalOpenAction(type,raw,button){var destination=String(raw.destino||raw.conteudo||'');if(type==='Link'){if(destination)window.open(destination,'_blank','noopener,noreferrer');return;}if(type==='PopupHtml'){verticalSnippet(raw.conteudo,raw.titulo||button.textContent.trim());return;}if(type==='PopupImagem'){var image=verticalAsset(raw.urlImagem||destination);var extra=raw.imageActionHtml||'';verticalSnippet('<div style="font-family:sans-serif;padding:12px;text-align:center"><img src="'+image.replace(/"/g,'&quot;')+'" style="max-width:100%;border-radius:14px" alt="Imagem do convite">'+extra+'</div>',raw.titulo||button.textContent.trim());return;}if(type==='Galeria'){var values=Array.isArray(raw.conteudo)?raw.conteudo:[];verticalSnippet('<div style="font-family:sans-serif;padding:12px">'+values.map(function(src){return '<img src="'+verticalAsset(src).replace(/"/g,'&quot;')+'" style="width:100%;border-radius:12px;margin-bottom:8px" alt="Galeria">';}).join('')+'</div>',raw.titulo||button.textContent.trim());return;}if(type==='RSVPDatabase'){verticalSnippet(raw.conteudo||'<p>RSVP Inteligente ainda não foi conectado.</p>',raw.titulo||'Confirmar presença');return;}if(type==='RSVP'){var cfg=raw.rsvpConfig||{};var phone=String(raw.whatsapp||'').replace(/\D/g,'');var form='<form id="verticalRsvpForm" style="display:grid;gap:10px;font-family:sans-serif;padding:14px"><label>Nome<input name="name" required style="width:100%;padding:9px"></label>'+(cfg.exibirWhatsapp?' <label>WhatsApp<input name="whatsapp" inputmode="tel" style="width:100%;padding:9px"></label>':'')+'<button style="padding:10px;border:0;border-radius:999px;background:#9e6665;color:#fff">Confirmar presença</button><p id="verticalRsvpMessage"></p></form>';var wrap=verticalOverlay(form,raw.titulo||'Confirmar presença');wrap.querySelector('#verticalRsvpForm').addEventListener('submit',function(event){event.preventDefault();var data=new FormData(event.currentTarget);var name=String(data.get('name')||'').trim();if(phone){window.open('https://wa.me/'+phone+'?text='+encodeURIComponent('Olá! '+name+' confirmou presença.'),'_blank','noopener,noreferrer');}var message=wrap.querySelector('#verticalRsvpMessage');message.textContent='Resposta registrada para este convite.';window.dispatchEvent(new CustomEvent('builder:action',{detail:{type:'RSVP',buttonId:raw.id,value:{name:name,whatsapp:data.get('whatsapp')||''}}}));});return;}if(type==='GiftListIntelligent'){var url=raw.giftListPublicUrl||raw.giftListPanelUrl||destination;if(url)window.open(url,'_blank','noopener,noreferrer');return;}window.dispatchEvent(new CustomEvent('builder:action',{detail:{type:type,buttonId:raw.id}}));}window.__verticalAssetPrefix__=${escapeScriptJson(assetPrefix)};document.addEventListener('click',function(event){var button=event.target.closest('[data-builder-action]');if(!button)return;event.preventDefault();event.stopImmediatePropagation();var type=button.dataset.builderAction;var raw=(window.config.botoes||[]).find(function(item){return String(item.id)===String(button.dataset.builderButtonId);})||{};if(typeof raw.conteudo==='string'&&type!=='RSVPDatabase')button.dataset.builderContent=raw.conteudo;window.dispatchEvent(new CustomEvent('builder:action',{detail:{type:type,buttonId:raw.id}}));if(window.parent&&window.parent!==window){window.parent.postMessage({source:'builder-vertical-invite',type:'builder:action',detail:{type:type,buttonId:raw.id}},'*');}verticalOpenAction(type,raw,button);},true);</script>
</body></html>`;
}

function buildVerticalInviteFiles(config, options = {}) {
    const normalized = normalizeVerticalConfig(config, options);
    validateVerticalConfig(normalized);
    return {
        indexHtml: renderVerticalInviteHtml(normalized, options),
        configJs: `window.config = ${JSON.stringify(prefixConfigAssetPaths(clone(options.publicRoot ? buildPublicVerticalConfig(normalized) : normalized), options.assetPrefix || ''), null, 2)};\n`
    };
}

function buildVerticalIndividualConfig(config, couple) {
    const normalized = normalizeVerticalConfig(config);
    const selected = normalized.convite.vertical.couples.find(item => item.id === couple.id);
    if (!selected) return null;
    const next = clone(normalized);
    next.convite.vertical.couples = [selected];
    next.convite.vertical.currentCoupleId = selected.id;
    return next;
}

function buildVerticalPublishPages(config) {
    const normalized = normalizeVerticalConfig(config);
    validateVerticalConfig(normalized);
    const pages = [{ path: 'index.html', config: buildPublicVerticalConfig(normalized), coupleId: null, assetPrefix: '', publicRoot: true }];
    for (const couple of normalized.convite.vertical.couples) {
        const individualConfig = buildVerticalIndividualConfig(normalized, couple);
        pages.push({
            path: `evento/${assertSafeCoupleSlug(couple.slug)}/index.html`,
            config: individualConfig,
            coupleId: couple.id,
            assetPrefix: '../../',
            publicRoot: false
        });
    }
    return pages;
}

function getVerticalAssetPaths(config, indexHtml = '') {
    const paths = new Set();
    const scan = value => {
        if (typeof value === 'string') {
            const match = value.match(/(?:^|["'()\s])((?:\.\.\/)*assets\/[A-Za-z0-9._/-]+)/);
            if (match) {
                const clean = normalizeVerticalAssetPath(match[1].replace(/^\.\.\//g, ''));
                if (clean) paths.add(clean);
            }
            return;
        }
        if (Array.isArray(value)) return value.forEach(scan);
        if (value && typeof value === 'object') Object.values(value).forEach(scan);
    };
    scan(config);
    scan(indexHtml);
    return [...paths].sort();
}

module.exports = {
    COUPLE_SLUG_PATTERN,
    DEFAULT_THEME,
    VERTICAL_ACTIONS,
    VERTICAL_SCHEMA,
    assertSafeCoupleSlug,
    buildVerticalIndividualConfig,
    buildVerticalInviteFiles,
    buildVerticalPublishPages,
    clone,
    createVerticalInviteConfig,
    getVerticalAssetPaths,
    normalizeCouples,
    normalizeVerticalAssetPath,
    normalizeVerticalConfig,
    renderVerticalInviteHtml,
    slugify,
    validateVerticalConfig
};
