(() => {
    'use strict';

    const $ = selector => document.querySelector(selector);
    const $$ = selector => [...document.querySelectorAll(selector)];
    const app = $('#app');
    const state = {
        mode: 'convidados',
        slug: '',
        revision: '',
        config: null,
        selectedSectionId: null,
        previewCoupleId: '',
        eventSource: null,
        previewTimer: null,
        saveInFlight: false,
        conflict: null,
        imageInteraction: null,
        editGeneration: 0
    };

    function clone(value) {
        return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
    }

    function escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function id(prefix) {
        if (window.crypto?.randomUUID) return `${prefix}${window.crypto.randomUUID()}`;
        return `${prefix}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
    }

    function toast(message, kind = '') {
        const element = $('#toast');
        element.textContent = message;
        element.className = `toast show ${kind}`.trim();
        clearTimeout(element._timer);
        element._timer = setTimeout(() => { element.className = 'toast'; }, 4200);
    }

    function showScreen(screenId) {
        $$('.screen').forEach(screen => { screen.hidden = screen.id !== screenId; });
    }

    async function api(url, options = {}) {
        const response = await fetch(url, options);
        const contentType = response.headers.get('content-type') || '';
        const payload = contentType.includes('application/json') ? await response.json() : await response.text();
        if (!response.ok) {
            const error = new Error(payload?.error || `Falha HTTP ${response.status}`);
            error.status = response.status;
            error.code = payload?.code;
            error.details = payload?.details;
            error.payload = payload;
            throw error;
        }
        return payload;
    }

    function defaultCouple(index) {
        return { name: `Pessoa ${index + 1} & Pessoa ${index + 2}`, slug: '', note: '' };
    }

    function showCreate(mode) {
        state.mode = mode;
        $('#createTitle').textContent = mode === 'padrinhos' ? 'Convite de padrinhos' : 'Convite de convidados';
        $('#createCouples').hidden = mode !== 'padrinhos';
        if (mode === 'padrinhos' && !$('#createCoupleRows').children.length) addCreateCouple();
        $('#createSlug').value = '';
        $('#createEventName').value = '';
        $('#createDate').value = '';
        $('#createTime').value = '';
        $('#createAddress').value = '';
        showScreen('createScreen');
        $('#createSlug').focus();
    }

    function addCreateCouple(couple = null) {
        const item = couple || defaultCouple($('#createCoupleRows').children.length);
        const row = document.createElement('div');
        row.className = 'couple-row';
        row.innerHTML = `<label>Nome do casal<input data-create-couple-name value="${escapeHtml(item.name)}" required></label><label>Slug individual<input data-create-couple-slug value="${escapeHtml(item.slug || '')}" placeholder="gerado-ao-criar"></label><label>Observação<input data-create-couple-note value="${escapeHtml(item.note || '')}" placeholder="opcional"></label><button class="remove-couple" type="button" aria-label="Remover casal">Remover</button>`;
        row.querySelector('.remove-couple').addEventListener('click', () => row.remove());
        $('#createCoupleRows').appendChild(row);
    }

    function collectCreateCouples() {
        return $$('#createCoupleRows .couple-row').map(row => ({
            name: row.querySelector('[data-create-couple-name]').value.trim(),
            slug: row.querySelector('[data-create-couple-slug]').value.trim(),
            note: row.querySelector('[data-create-couple-note]').value.trim()
        })).filter(couple => couple.name);
    }

    async function createInvite(event) {
        event.preventDefault();
        const form = event.currentTarget;
        const payload = {
            slug: $('#createSlug').value.trim().toLowerCase(),
            mode: state.mode,
            couples: state.mode === 'padrinhos' ? collectCreateCouples() : undefined,
            event: {
                nome: $('#createEventName').value.trim(),
                data: $('#createDate').value.trim(),
                hora: $('#createTime').value.trim(),
                endereco: $('#createAddress').value.trim()
            }
        };
        try {
            const created = await api('/api/vertical-editor/invites', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-Builder-Actor': 'user' },
                body: JSON.stringify(payload)
            });
            state.slug = created.slug;
            state.revision = created.revision;
            state.config = created.config;
            state.config.evento.nome = $('#createEventName').value.trim();
            state.config.evento.data = $('#createDate').value.trim();
            state.config.evento.hora = $('#createTime').value.trim();
            state.config.evento.endereco = $('#createAddress').value.trim();
            state.selectedSectionId = state.config.convite.vertical.sections[0]?.id || null;
            await saveInvite({ silent: true, expectedRevision: state.revision });
            openEditorFromState();
            connectEvents();
            toast('Convite criado e conectado ao Builder.', 'success');
        } catch (error) {
            toast(error.message, 'error');
        } finally {
            form.querySelector('[type="submit"]')?.removeAttribute('disabled');
        }
    }

    async function loadCatalog() {
        $('#catalogStatus').textContent = 'Carregando…';
        try {
            const data = await api('/api/vertical-editor/catalog');
            const list = $('#catalogList');
            if (!data.invites?.length) {
                list.innerHTML = '<div class="catalog-empty">Nenhum convite vertical salvo ainda.</div>';
            } else {
                list.innerHTML = data.invites.map(invite => `<div class="catalog-row"><div><strong>${escapeHtml(invite.title || invite.slug)}</strong><small>${escapeHtml(invite.slug)} · ${invite.mode === 'padrinhos' ? `${invite.couples.length} casal(is)` : 'convidados'}</small></div><button class="button small" type="button" data-open-slug="${escapeHtml(invite.slug)}">Abrir editor</button></div>`).join('');
                list.querySelectorAll('[data-open-slug]').forEach(button => button.addEventListener('click', () => openInvite(button.dataset.openSlug)));
            }
            $('#catalogStatus').textContent = `${data.invites?.length || 0} salvo(s)`;
        } catch (error) {
            $('#catalogStatus').textContent = 'Indisponível';
            toast(error.message, 'error');
        }
    }

    async function openInvite(slug) {
        try {
            const data = await api(`/api/vertical-editor/invites/${encodeURIComponent(slug)}`);
            state.slug = data.slug;
            state.revision = data.revision;
            state.config = data.config;
            state.mode = state.config.convite.vertical.mode;
            state.selectedSectionId = state.config.convite.vertical.sections[0]?.id || null;
            state.conflict = null;
            openEditorFromState();
            connectEvents();
            schedulePreview();
        } catch (error) {
            toast(error.message, 'error');
        }
    }

    function openEditorFromState() {
        showScreen('editorScreen');
        $('#editorTitle').textContent = state.config?.evento?.nome || state.config?.convite?.seo?.pageTitle || 'Convite especial';
        $('#editorSlugLabel').textContent = `${state.slug} · ${state.mode === 'padrinhos' ? 'padrinhos' : 'convidados'}`;
        renderAllControls();
        updatePreviewCoupleSelect();
        schedulePreview();
    }

    function vertical() { return state.config.convite.vertical; }

    function renderAllControls() {
        renderIdentityControls();
        renderSectionControls();
        renderActionControls();
        renderCoupleControls();
        renderPreviewRail();
    }

    function bindValue(element, callback) {
        element.addEventListener('input', callback);
        element.addEventListener('change', callback);
    }

    function renderIdentityControls() {
        const theme = vertical().theme;
        $('#identityControls').innerHTML = `<div class="identity-grid"><label>Nome exibido<input data-field="evento.nome" value="${escapeHtml(state.config.evento?.nome || '')}" placeholder="Nome do evento"></label><label>Paleta editorial<select data-theme-field="headingFont"><option value="Cormorant Garamond">Cormorant Garamond</option><option value="Playfair Display">Playfair Display</option><option value="Libre Baskerville">Libre Baskerville</option></select></label><label>Data<input data-field="evento.data" value="${escapeHtml(state.config.evento?.data || '')}" placeholder="Data"></label><label>Horário<input data-field="evento.hora" value="${escapeHtml(state.config.evento?.hora || '')}" placeholder="Horário"></label><label>Endereço<input data-field="evento.endereco" value="${escapeHtml(state.config.evento?.endereco || '')}" placeholder="Endereço"></label><label>Fonte do corpo<select data-theme-field="bodyFont"><option value="Montserrat">Montserrat</option><option value="Source Sans 3">Source Sans 3</option><option value="Lora">Lora</option></select></label></div><div class="identity-grid"><label>Fundo<input type="color" data-theme-field="background" value="${escapeHtml(theme.background)}"></label><label>Superfície<input type="color" data-theme-field="surface" value="${escapeHtml(theme.surface)}"></label><label>Texto<input type="color" data-theme-field="text" value="${escapeHtml(theme.text)}"></label><label>Detalhe<input type="color" data-theme-field="accent" value="${escapeHtml(theme.accent)}"></label></div>`;
        $('#identityControls').querySelectorAll('[data-field]').forEach(input => bindValue(input, () => setPath(state.config, input.dataset.field, input.value)));
        $('#identityControls').querySelectorAll('[data-theme-field]').forEach(input => {
            input.value = theme[input.dataset.themeField] || input.value;
            bindValue(input, () => { vertical().theme[input.dataset.themeField] = input.value; schedulePreview(); });
        });
    }

    function setPath(object, path, value) {
        const parts = path.split('.');
        let target = object;
        for (let i = 0; i < parts.length - 1; i += 1) target = target[parts[i]] ||= {};
        target[parts.at(-1)] = value;
        if (path === 'evento.nome') $('#editorTitle').textContent = value || 'Convite especial';
        schedulePreview();
    }

    function addSection() {
        const section = { id: id('section_'), type: 'custom', title: 'Nova seção', text: '', icon: 'fa-solid fa-sparkles', href: '', style: { textAlign: 'center', background: '', color: '', fontFamily: '' }, image: null };
        vertical().sections.push(section);
        state.selectedSectionId = section.id;
        renderSectionControls();
        schedulePreview();
    }

    function moveSection(index, delta) {
        const sections = vertical().sections;
        const target = index + delta;
        if (target < 0 || target >= sections.length) return;
        [sections[index], sections[target]] = [sections[target], sections[index]];
        renderSectionControls();
        schedulePreview();
    }

    function removeSection(index) {
        if (vertical().sections.length <= 1) return toast('O convite precisa ter ao menos uma seção.', 'error');
        const [removed] = vertical().sections.splice(index, 1);
        if (state.selectedSectionId === removed.id) state.selectedSectionId = vertical().sections[0].id;
        renderSectionControls();
        schedulePreview();
    }

    function renderSectionControls() {
        const sections = vertical().sections;
        $('#sectionControls').innerHTML = sections.map((section, index) => `<article class="section-control ${state.selectedSectionId === section.id ? 'selected' : ''}" data-section-control="${escapeHtml(section.id)}"><div class="section-heading"><button type="button" data-select-section="${escapeHtml(section.id)}" aria-label="Selecionar seção">☷</button><strong>${escapeHtml(section.title || `Seção ${index + 1}`)}</strong><div class="section-reorder"><button type="button" data-up-section="${index}" aria-label="Subir seção">↑</button><button type="button" data-down-section="${index}" aria-label="Descer seção">↓</button><button type="button" data-remove-section="${index}" aria-label="Remover seção">×</button></div></div><div class="section-fields"><label>Tipo<select data-section-field="type"><option value="hero">Capa</option><option value="custom">Texto</option><option value="date">Data</option><option value="location">Local</option><option value="couples">Casais</option><option value="actions">Ações</option></select></label><label>Título<input data-section-field="title" value="${escapeHtml(section.title)}" placeholder="Título da seção"></label><label>Texto<textarea data-section-field="text" placeholder="Texto da seção">${escapeHtml(section.text)}</textarea></label><label>Ícone<input data-section-field="icon" value="${escapeHtml(section.icon)}" placeholder="fa-solid fa-heart"></label><label>Destino opcional<input data-section-field="href" value="${escapeHtml(section.href)}" placeholder="https://..."></label><div class="identity-grid"><label>Alinhamento<select data-section-field="textAlign"><option value="left">Esquerda</option><option value="center">Centro</option><option value="right">Direita</option></select></label><label>Fonte<input data-section-field="fontFamily" value="${escapeHtml(section.style?.fontFamily || '')}" placeholder="inherit"></label></div><div class="section-image"><strong>Imagem da seção</strong>${section.image?.src ? `<div class="image-stage" tabindex="0" data-image-stage="${escapeHtml(section.id)}"><img src="${escapeHtml(`/preview/${encodeURIComponent(state.slug)}/${section.image.src}`)}" alt="Imagem da seção"><span class="image-handle" data-image-handle="${escapeHtml(section.id)}" aria-hidden="true"></span></div><span class="image-help">Arraste na área para mover. Use o quadrado para redimensionar. Setas do teclado movem; Shift acelera.</span>` : ''}<label class="drop-target">Arraste uma imagem aqui ou escolha um arquivo<input type="file" accept="image/*" data-image-file="${escapeHtml(section.id)}" hidden></label>${section.image?.src ? `<div class="identity-grid"><label>Posição X<input type="number" min="0" max="100" step="1" data-image-field="x" value="${section.image.x}"></label><label>Posição Y<input type="number" min="0" max="100" step="1" data-image-field="y" value="${section.image.y}"></label><label>Largura<input type="number" min="5" max="100" step="1" data-image-field="width" value="${section.image.width}"></label><label>Altura<input type="number" min="5" max="100" step="1" data-image-field="height" value="${section.image.height}"></label><label>Rotação<input type="number" min="-180" max="180" step="1" data-image-field="rotation" value="${section.image.rotation}"></label></div>` : '<small class="image-help">O arquivo é anexado ao asset real do convite quando você salvar.</small>'}</div></div></article>`).join('');
        sections.forEach((section, index) => {
            const root = $(`[data-section-control="${CSS.escape(section.id)}"]`);
            root.querySelector('[data-section-field="type"]').value = section.type;
            root.querySelector('[data-section-field="textAlign"]').value = section.style?.textAlign || 'center';
            root.querySelectorAll('[data-section-field]').forEach(input => bindValue(input, () => {
                const field = input.dataset.sectionField;
                if (field === 'textAlign' || field === 'fontFamily') section.style[field] = input.value;
                else section[field] = input.value;
                root.querySelector('.section-heading strong').textContent = section.title || `Seção ${index + 1}`;
                schedulePreview();
            }));
            root.querySelector('[data-select-section]').addEventListener('click', () => { state.selectedSectionId = section.id; renderSectionControls(); });
            root.querySelector('[data-up-section]').addEventListener('click', () => moveSection(index, -1));
            root.querySelector('[data-down-section]').addEventListener('click', () => moveSection(index, 1));
            root.querySelector('[data-remove-section]').addEventListener('click', () => removeSection(index));
            root.querySelector('[data-image-file]').addEventListener('change', event => { if (event.target.files[0]) uploadSectionImage(section.id, event.target.files[0]); });
            const target = root.querySelector('.drop-target');
            ['dragenter', 'dragover'].forEach(type => target.addEventListener(type, event => { event.preventDefault(); target.classList.add('is-dragging'); }));
            ['dragleave', 'drop'].forEach(type => target.addEventListener(type, event => { event.preventDefault(); target.classList.remove('is-dragging'); }));
            target.addEventListener('drop', event => { if (event.dataTransfer.files[0]) uploadSectionImage(section.id, event.dataTransfer.files[0]); });
            root.querySelectorAll('[data-image-field]').forEach(input => bindValue(input, () => { section.image[input.dataset.imageField] = Number(input.value); schedulePreview(); }));
            const stage = root.querySelector('[data-image-stage]');
            if (stage) installImageInteraction(stage, section);
        });
    }

    function renderPreviewRail() {
        const rail = $('#previewRail');
        if (!rail || !state.config) return;
        rail.innerHTML = vertical().sections.map((section, index) => `<div class="preview-rail-item ${state.selectedSectionId === section.id ? 'active' : ''}" data-preview-rail="${escapeHtml(section.id)}"><strong>${escapeHtml(section.title || `Seção ${index + 1}`)}</strong><small>${escapeHtml(section.type || 'custom')}</small><button type="button" data-rail-select="${escapeHtml(section.id)}">Editar seção</button></div>`).join('');
        rail.querySelectorAll('[data-rail-select]').forEach(button => button.addEventListener('click', () => {
            state.selectedSectionId = button.dataset.railSelect;
            renderPreviewRail();
            const control = document.querySelector(`[data-section-control="${CSS.escape(state.selectedSectionId)}"]`);
            control?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            control?.classList.add('selected');
        }));
    }

    function syncImageStageDom(stage, section) {
        const image = stage.querySelector('img');
        if (image) {
            image.style.left = `${section.image.x}%`;
            image.style.top = `${section.image.y}%`;
            image.style.width = `${section.image.width}%`;
            image.style.height = `${section.image.height}%`;
            image.style.transform = `translate(-50%, -50%) rotate(${section.image.rotation}deg)`;
        }
        stage.querySelectorAll('[data-image-field]').forEach(input => {
            const value = section.image[input.dataset.imageField];
            if (document.activeElement !== input && value !== undefined) input.value = value;
        });
    }

    function installImageInteraction(stage, section) {
        const getPoint = event => ({ x: event.clientX, y: event.clientY });
        stage.addEventListener('pointerdown', event => {
            event.preventDefault();
            if (stage.setPointerCapture) stage.setPointerCapture(event.pointerId);
            const rect = stage.getBoundingClientRect();
            const point = getPoint(event);
            state.imageInteraction = { section, resize: event.target.matches('[data-image-handle]'), start: point, rect, image: clone(section.image) };
        });
        stage.addEventListener('pointermove', event => {
            const interaction = state.imageInteraction;
            if (!interaction || interaction.section !== section) return;
            const deltaX = ((event.clientX - interaction.start.x) / interaction.rect.width) * 100;
            const deltaY = ((event.clientY - interaction.start.y) / interaction.rect.height) * 100;
            if (interaction.resize) {
                section.image.width = Math.max(5, Math.min(100, interaction.image.width + deltaX));
                section.image.height = Math.max(5, Math.min(100, interaction.image.height + deltaY));
            } else {
                section.image.x = Math.max(0, Math.min(100, interaction.image.x + deltaX));
                section.image.y = Math.max(0, Math.min(100, interaction.image.y + deltaY));
            }
            syncImageStageDom(stage, section);
            schedulePreview();
        });
        const finishPointerInteraction = event => {
            if (state.imageInteraction?.section !== section) return;
            state.imageInteraction = null;
            if (event?.pointerId !== undefined && stage.releasePointerCapture && stage.hasPointerCapture?.(event.pointerId)) {
                stage.releasePointerCapture(event.pointerId);
            }
            renderSectionControls();
        };
        stage.addEventListener('pointerup', finishPointerInteraction);
        stage.addEventListener('pointercancel', finishPointerInteraction);
        stage.addEventListener('lostpointercapture', finishPointerInteraction);
        stage.addEventListener('keydown', event => {
            const step = event.shiftKey ? 5 : 1;
            if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
            event.preventDefault();
            if (event.key === 'ArrowLeft') section.image.x = Math.max(0, section.image.x - step);
            if (event.key === 'ArrowRight') section.image.x = Math.min(100, section.image.x + step);
            if (event.key === 'ArrowUp') section.image.y = Math.max(0, section.image.y - step);
            if (event.key === 'ArrowDown') section.image.y = Math.min(100, section.image.y + step);
            renderSectionControls();
            schedulePreview();
        });
    }

    async function uploadSectionImage(sectionId, file) {
        try {
            if (!await saveInvite({silent:true})) return;
            const image = await new Promise((resolve,reject)=>{
                const reader=new FileReader();
                reader.onload=()=>resolve(reader.result);
                reader.onerror=reject;
                reader.readAsDataURL(file);
            });
            const result=await api('/api/vertical-editor/invites/'+state.slug+'/assets',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({image,sectionId,expectedRevision:state.revision})});
            if (result.config) { state.config = result.config; state.revision = result.revision; }
            renderSectionControls();
            schedulePreview();
            toast('Imagem anexada ao asset do convite.', 'success');
        } catch (error) {
            if (error.code === 'CONFIG_REVISION_CONFLICT') showConflict(error);
            else toast(error.message, 'error');
        }
    }

    function renderActionControls() {
        const buttons = state.config.botoes || [];
        $('#actionControls').innerHTML = buttons.map((button, index) => `<div class="action-row" data-action-row="${index}"><label>Ação<select data-action-field="tipoAcao"><option>Link</option><option>PopupHtml</option><option>PopupImagem</option><option>Galeria</option><option>RSVP</option><option>RSVPDatabase</option><option>GiftListIntelligent</option></select></label><label>Título<input data-action-field="titulo" value="${escapeHtml(button.titulo || '')}"></label><label>Ícone<input data-action-field="icone" value="${escapeHtml(button.icone || '')}"></label><label>Destino / conteúdo<textarea data-action-field="conteudo" rows="2">${escapeHtml(typeof button.conteudo === 'string' ? button.conteudo : JSON.stringify(button.conteudo || []))}</textarea></label></div>`).join('');
        buttons.forEach((button, index) => {
            const row = $(`[data-action-row="${index}"]`);
            row.querySelector('[data-action-field="tipoAcao"]').value = button.tipoAcao || 'Link';
            row.querySelectorAll('[data-action-field]').forEach(input => bindValue(input, () => {
                const field = input.dataset.actionField;
                button[field] = input.value;
                schedulePreview();
            }));
        });
    }

    function renderCoupleControls() {
        const container = $('#coupleControls');
        if (vertical().mode !== 'padrinhos') { container.innerHTML = '<p class="image-help">Este convite não usa páginas individuais de padrinhos.</p>'; return; }
        const couples = vertical().couples || [];
        container.innerHTML = `<button class="button small" id="addEditorCoupleButton" type="button">Adicionar casal</button>${couples.map((couple, index) => `<div class="couple-row" data-editor-couple="${escapeHtml(couple.id)}"><label>Nome<input data-couple-field="name" value="${escapeHtml(couple.name)}"></label><label>Slug estável<input data-couple-field="slug" value="${escapeHtml(couple.slug)}" readonly></label><label>Observação<input data-couple-field="note" value="${escapeHtml(couple.note || '')}"></label><button class="remove-couple" type="button" data-remove-couple="${index}">Remover</button></div>`).join('')}`;
        $('#addEditorCoupleButton').addEventListener('click', () => { couples.push({ id: id('couple_'), name: 'Novo casal', slug: `casal-${couples.length + 1}`, personA: '', personB: '', note: '' }); renderCoupleControls(); schedulePreview(); });
        couples.forEach(couple => {
            const row = $(`[data-editor-couple="${CSS.escape(couple.id)}"]`);
            row.querySelectorAll('[data-couple-field]').forEach(input => bindValue(input, () => { couple[input.dataset.coupleField] = input.value; schedulePreview(); }));
        });
        container.querySelectorAll('[data-remove-couple]').forEach(button => button.addEventListener('click', () => { couples.splice(Number(button.dataset.removeCouple), 1); renderCoupleControls(); schedulePreview(); }));
    }

    function updatePreviewCoupleSelect() {
        const select = $('#previewCoupleSelect');
        const couples = vertical().couples || [];
        select.innerHTML = '<option value="">Convite principal</option>' + couples.map(couple => `<option value="${escapeHtml(couple.id)}">${escapeHtml(couple.name)}</option>`).join('');
        select.value = state.previewCoupleId;
    }

    function schedulePreview(dirty = true) {
        if (!state.config || !state.slug) return;
        if (dirty) state.editGeneration += 1;
        clearTimeout(state.previewTimer);
        $('#previewStatus').textContent = 'Atualizando…';
        state.previewTimer = setTimeout(updatePreview, 160);
    }

    async function updatePreview() {
        try {
            const html = await api('/api/vertical-editor/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ config: state.config, coupleId: state.previewCoupleId || null }) });
            $('#previewFrame').srcdoc = html;
            $('#previewStatus').textContent = 'Render compartilhado';
        } catch (error) {
            $('#previewStatus').textContent = 'Falha no preview';
            toast(error.message, 'error');
        }
    }

    async function saveInvite(options = {}) {
        if (!state.config || state.saveInFlight) return false;
        state.saveInFlight = true;
        const generationAtStart = state.editGeneration;
        const submittedConfig = clone(state.config);
        if (!options.silent) $('#saveStatus').textContent = 'Salvando…';
        try {
            const result = await api(`/api/vertical-editor/invites/${encodeURIComponent(state.slug)}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json', 'If-Match': state.revision, 'X-Builder-Actor': 'user' },
                body: JSON.stringify({ expectedRevision: options.expectedRevision || state.revision, config: submittedConfig, collaboration: { sessionId: getSessionId(), resourceKeys: ['field:/convite/vertical'] } })
            });
            state.revision = result.revision;
            state.conflict = null;
            if (state.editGeneration === generationAtStart) {
                state.config = result.config;
                if (!options.silent) { $('#saveStatus').textContent = 'Alterações salvas'; toast('Alterações salvas no Builder.', 'success'); }
                renderAllControls();
                updatePreviewCoupleSelect();
                schedulePreview(false);
            } else if (!options.silent) {
                $('#saveStatus').textContent = 'Alterações novas mantidas';
                toast('O salvamento concluiu; suas alterações feitas durante a gravação ficaram preservadas. Salve novamente.', 'success');
            }
            return true;
        } catch (error) {
            if (error.code === 'CONFIG_REVISION_CONFLICT') await showConflict(error);
            else toast(error.message, 'error');
            if (!options.silent) $('#saveStatus').textContent = 'Conflito ou falha';
            return false;
        } finally {
            state.saveInFlight = false;
        }
    }

    function getSessionId() {
        const key = 'builder.vertical.editor.session';
        let value = sessionStorage.getItem(key);
        if (!value) { value = id('session_'); sessionStorage.setItem(key, value); }
        return value;
    }

    async function showConflict(error) {
        try {
            const latest = await api(`/api/vertical-editor/invites/${encodeURIComponent(state.slug)}`);
            state.conflict = latest;
            const shouldReload = window.confirm('O convite mudou em outra sessão. OK recarrega a revisão atual; Cancelar mantém sua edição local para você revisar e salvar depois.');
            if (shouldReload) {
                state.config = latest.config;
                state.revision = latest.revision;
                renderAllControls();
                updatePreviewCoupleSelect();
                schedulePreview(false);
                $('#saveStatus').textContent = 'Revisão atual carregada';
            } else {
                $('#saveStatus').textContent = 'Conflito: edição local preservada';
                toast('Sua edição local foi preservada; recarregue a revisão antes de tentar mesclar.', 'error');
            }
        } catch (_) {
            toast(error.message || 'Conflito de revisão.', 'error');
        }
    }

    function connectEvents() {}
    async function openBuilder() {
        if (!await saveInvite()) return;
        try {
            const result = await api('/export/'+state.slug, {method:'POST', headers:{'Content-Type':'application/json'},body:'{}'});
            window.alert('HTML salvo em '+result.folder);
        } catch(error) { toast(error.message,'error'); }
    }
    function openLocalPreview() {
        window.open('/preview/'+state.slug+'?couple='+encodeURIComponent(state.previewCoupleId || ''),'_blank','noopener');
    }
    function init() {
        document.querySelectorAll('[data-create-mode]').forEach(button => button.addEventListener('click', () => showCreate(button.dataset.createMode)));
        $('#reloadCatalogButton').addEventListener('click', loadCatalog);
        $('#createForm').addEventListener('submit', createInvite);
        $('#cancelCreateButton').addEventListener('click', () => showScreen('homeScreen'));
        $('#cancelCreateButtonBottom').addEventListener('click', () => showScreen('homeScreen'));
        $('#addCreateCoupleButton').addEventListener('click', () => addCreateCouple());
        $('#backHomeButton').addEventListener('click', () => { state.eventSource?.close(); showScreen('homeScreen'); loadCatalog(); });
        $('#openBuilderButton').addEventListener('click', () => openBuilder());
        $('#saveButton').addEventListener('click', () => saveInvite());
        $('#addSectionButton').addEventListener('click', addSection);
        $('#previewCoupleSelect').addEventListener('change', event => { state.previewCoupleId = event.target.value; schedulePreview(); });
        $('#openPublishedPreviewButton').addEventListener('click', openLocalPreview);
        $('#openBuilderPublishButton').addEventListener('click', () => openBuilder());
        const params = new URLSearchParams(window.location.search);
        loadCatalog();
        if (params.get('edit')) openInvite(params.get('edit'));
    }

    window.addEventListener('beforeunload', () => state.eventSource?.close());
    document.addEventListener('DOMContentLoaded', init);
})();
