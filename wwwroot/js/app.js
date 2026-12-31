/**
 * Game Tracker "Nota 11" - Main Application Logic (Vue 3)
 * Compatível tanto com execução direta (duplo clique no index.html) quanto servidores web.
 * Sem dependências de APIs externas: entrada direta de URL com atalho inteligente para Google Imagens.
 */

function initApp() {
  if (!window.Vue) {
    console.error('Vue 3 não foi carregado corretamente.');
    const appEl = document.getElementById('app');
    if (appEl) {
      appEl.removeAttribute('v-cloak');
      appEl.innerHTML = `
        <div style="padding: 40px; text-align: center; color: #ef4444; font-family: sans-serif;">
          <h2 style="font-size: 24px; margin-bottom: 12px; color: #f59e0b;">Nota 11 - Carregando Interface</h2>
          <p style="color: #94a3b8; margin-bottom: 20px;">Os scripts da interface estão sendo inicializados...</p>
          <button onclick="location.reload()" style="background: #6366f1; color: white; border: none; padding: 10px 20px; border-radius: 8px; cursor: pointer; font-weight: bold;">Recarregar</button>
        </div>
      `;
    }
    return;
  }

  const { createApp, ref, computed, onMounted, watch, nextTick } = Vue;
  const StorageService = window.StorageService;
  const PlaceholderGenerator = window.PlaceholderGenerator;
  const IgdbService = window.IgdbService || window.IGDBService;
  const SAMPLE_GAMES = window.SAMPLE_GAMES || [];
  const DEFAULT_PROFILE = (typeof window !== 'undefined' && window.DEFAULT_PROFILE) || (StorageService && StorageService.DEFAULT_PROFILE) || {
    name: 'Jogador',
    nickname: 'Gamer Master',
    avatarUrl: '',
    bio: 'Registro pessoal de jogos concluídos, tempos e avaliações.',
    favoritePlatform: 'PC - Computador',
    favoriteGenre: '',
    top5GameIds: [],
    top5Games: [],
    myConsoles: '',
    mySetup: '',
    socialTwitter: '',
    socialInstagram: '',
    socialWebsite: '',
    socialSteam: '',
    socialTwitch: '',
    socialDiscord: '',
    socialYoutube: ''
  };

  const app = createApp({
    setup() {
      // =======================================================================
      // REATIVIDADE & ESTADO DA APLICAÇÃO
      // =======================================================================
      const games = ref([]);
      const settings = ref(StorageService ? StorageService.loadSettings() : {});
      // Estado de Navegação, Visão e Formato de Exibição
      const activePage = ref('library'); // 'library' | 'stats'
      
      // Agrupamento: 'year' (Por Ano - Padrão de Alta Performance) | 'all' (Geral / Mostrar Tudo Junto)
      const currentGrouping = ref(
        settings.value.grouping || 
        (settings.value.defaultView === 'all' ? 'all' : 'year')
      );

      // Formato de Layout: 'grid' (Grade/Cards) | 'table' (Tabela/Lista)
      const currentLayout = ref(
        settings.value.layout || 
        (settings.value.defaultView === 'table' ? 'table' : (settings.value.yearViewMode || 'grid'))
      );

      // Pontes de compatibilidade reativa
      const currentView = computed({
        get: () => currentGrouping.value === 'year' ? 'year' : currentLayout.value,
        set: (val) => {
          if (val === 'year') {
            currentGrouping.value = 'year';
          } else {
            currentGrouping.value = 'all';
            currentLayout.value = val;
          }
        }
      });
      const yearViewMode = computed({
        get: () => currentLayout.value,
        set: (val) => {
          currentLayout.value = val;
        }
      });

      // Ano Vigente e Aba de Ano Selecionada (Padrão: Ano Atual)
      const currentCalendarYear = new Date().getFullYear();
      const savedYearTab = localStorage.getItem('nota11_selected_year_tab');
      const selectedYearTab = ref(savedYearTab && savedYearTab !== 'ALL' ? Number(savedYearTab) : currentCalendarYear);
      const isCurrentYear = (year) => Number(year) === currentCalendarYear;

      const hideTableCovers = ref(Boolean(settings.value.hideTableCovers));

      // Filtros e Ordenação
      const searchQuery = ref('');
      const platformFilter = ref('ALL');
      const genreFilter = ref('ALL');
      const ratingFilter = ref('ALL');
      const conditionFilter = ref('ALL');
      const yearFilter = ref('ALL');
      const sortBy = ref('date-desc');
      const onlyHandheldFilter = ref(false);
      const onlyPlatinumFilter = ref(false);
      const onlyReplayFilter = ref(false);
      const onlyEarlyAccessFilter = ref(false);
      const onlyRecompFilter = ref(false);
      const onlyDuplicatesFilter = ref(false);
      const isMobileFilterOpen = ref(false);
      const isZeradosControlsOpen = ref(true);
      const toggleZeradosControls = () => {
        isZeradosControlsOpen.value = !isZeradosControlsOpen.value;
        nextTick(() => refreshLucideIcons());
      };
      const isZeradosStatsOpen = ref(false);
      const toggleZeradosStats = () => {
        isZeradosStatsOpen.value = !isZeradosStatsOpen.value;
        nextTick(() => refreshLucideIcons());
      };
      const isEnrichCatalogModalOpen = ref(false);
      const openEnrichCatalogModal = () => {
        if (isLoggedInViewingOther.value) {
          exitViewedProfile({ targetPage: 'library', updateUrl: true });
        }
        isEnrichCatalogModalOpen.value = true;
        nextTick(() => refreshLucideIcons());
      };
      const closeEnrichCatalogModal = () => {
        isEnrichCatalogModalOpen.value = false;
      };
      const openContextAddGame = () => {
        if (isLoggedInViewingOther.value) {
          exitViewedProfile({ targetPage: 'library', updateUrl: true });
        }
        if (activePage.value === 'library' && heroTab.value === 'collection') {
          openCollectionAddModal();
        } else if (activePage.value === 'library' && heroTab.value === 'nowPlaying') {
          openAddGame('Jogando');
        } else if (activePage.value === 'library' && heroTab.value === 'backlog') {
          openAddGame('Backlog');
        } else {
          openAddGame('Zerado');
        }
      };
      const openContextShareModal = () => {
        if (activePage.value === 'stats') {
          openShareModal('stats');
        } else if (activePage.value === 'library' && heroTab.value === 'finished') {
          openShareModal('year', selectedYearTab.value === 'ALL' ? null : selectedYearTab.value);
        } else {
          openShareModal('nowPlaying');
        }
      };
      const isNarrowScreen = ref(typeof window !== 'undefined' ? window.innerWidth < 768 : false);
      const savedMobilePref = (typeof localStorage !== 'undefined' && localStorage.getItem('nota11_mobile_mode_pref')) || 'auto';
      const mobileModePref = ref(['auto', 'mobile', 'desktop'].includes(savedMobilePref) ? savedMobilePref : 'auto');
      const isMobileMode = computed(() => {
        if (mobileModePref.value === 'mobile') return true;
        if (mobileModePref.value === 'desktop') return false;
        return isNarrowScreen.value;
      });
      const applyMobileModeClasses = () => {
        if (typeof document === 'undefined') return;
        const root = document.documentElement;
        root.classList.toggle('is-mobile-mode', isMobileMode.value);
        root.classList.toggle('force-mobile-mode', mobileModePref.value === 'mobile');
        root.classList.toggle('force-desktop-mode', mobileModePref.value === 'desktop');
      };
      const setMobileModePref = (mode) => {
        const valid = ['auto', 'mobile', 'desktop'].includes(mode) ? mode : 'auto';
        mobileModePref.value = valid;
        try { localStorage.setItem('nota11_mobile_mode_pref', valid); } catch (e) {}
        applyMobileModeClasses();
        const labels = {
          auto: 'Modo de exibição: Automático (adapta à tela)',
          mobile: 'Modo Mobile ativado manualmente',
          desktop: 'Modo Desktop forçado'
        };
        showToast(labels[valid], 'info');
        nextTick(() => refreshLucideIcons());
      };

      // Bottom Sheets dedicados para o Modo Mobile
      const isZeradosFilterSheetOpen = ref(false);
      const openZeradosFilterSheet = () => {
        isZeradosFilterSheetOpen.value = true;
        nextTick(() => refreshLucideIcons());
      };
      const closeZeradosFilterSheet = () => {
        isZeradosFilterSheetOpen.value = false;
      };

      const mobileActionGame = ref(null);
      const openMobileGameActions = (game) => {
        if (!game) return;
        mobileActionGame.value = game;
        nextTick(() => refreshLucideIcons());
      };
      const closeMobileGameActions = () => {
        mobileActionGame.value = null;
      };

      const openBackupModal = () => {
        if (isLoggedInViewingOther.value) {
          exitViewedProfile({ targetPage: 'library', updateUrl: true });
        }
        isBackupOpen.value = true;
        nextTick(() => refreshLucideIcons());
      };

      const deleteGameFromModal = (gameOrForm) => {
        if (!gameOrForm) return;
        const target = (gameOrForm.id && games.value.find(g => g.id === gameOrForm.id)) || gameOrForm;
        isDetailOpen.value = false;
        isAddEditOpen.value = false;
        mobileActionGame.value = null;
        nextTick(() => {
          openDeleteConfirm(target);
          nextTick(() => refreshLucideIcons());
        });
      };

      const finishGameFromDetail = (game) => {
        if (!game) return;
        isDetailOpen.value = false;
        mobileActionGame.value = null;
        nextTick(() => {
          openQuickFinish(game);
          nextTick(() => refreshLucideIcons());
        });
      };

      const activeFiltersCount = computed(() => {
        let count = 0;
        if (platformFilter.value !== 'ALL') count++;
        if (genreFilter.value !== 'ALL') count++;
        if (ratingFilter.value !== 'ALL') count++;
        if (conditionFilter.value !== 'ALL') count++;
        if (yearFilter.value !== 'ALL') count++;
        if (onlyHandheldFilter.value) count++;
        if (onlyPlatinumFilter.value) count++;
        if (onlyReplayFilter.value) count++;
        if (onlyEarlyAccessFilter.value) count++;
        if (onlyRecompFilter.value) count++;
        if (onlyDuplicatesFilter.value) count++;
        return count;
      });

      const resetAllFilters = () => {
        searchQuery.value = '';
        platformFilter.value = 'ALL';
        genreFilter.value = 'ALL';
        ratingFilter.value = 'ALL';
        conditionFilter.value = 'ALL';
        yearFilter.value = 'ALL';
        onlyHandheldFilter.value = false;
        onlyPlatinumFilter.value = false;
        onlyReplayFilter.value = false;
        onlyEarlyAccessFilter.value = false;
        onlyRecompFilter.value = false;
        onlyDuplicatesFilter.value = false;
      };

      // Categorias Customizadas, Layouts (Grade vs Tabela) e Barra de Zoom Dinâmica
      const heroTab = ref(localStorage.getItem('nota11_hero_tab') || 'nowPlaying'); // 'nowPlaying' | 'finished' | 'backlog'
      const playingCategories = ref(StorageService ? StorageService.getPlayingCategories() : []);
      const nowPlayingViewMode = ref(localStorage.getItem('nota11_nowplaying_view') || 'shelves'); // 'shelves' | 'unified'
      const nowPlayingLayout = ref(
        localStorage.getItem('nota11_nowplaying_layout') || (localStorage.getItem('nota11_nowplaying_card_size') === 'list' ? 'table' : 'grid')
      ); // 'grid' | 'table'
      const backlogLayout = ref(
        localStorage.getItem('nota11_backlog_layout') || (localStorage.getItem('nota11_backlog_card_size') === 'list' ? 'table' : 'grid')
      ); // 'grid' | 'table'
      const cardZoom = ref(
        parseInt(localStorage.getItem('nota11_card_zoom') || '165', 10) || 165
      ); // 95px a 275px (default 165px)
      const nowPlayingCardSize = ref(localStorage.getItem('nota11_nowplaying_card_size') || 'normal');
      const backlogCardSize = ref(localStorage.getItem('nota11_backlog_card_size') || 'normal');
      const isNowPlayingLayoutMenuOpen = ref(false);
      const isBacklogLayoutMenuOpen = ref(false);
      const isBacklogHltbSyncing = ref(false);
      const isManagePlayingCategoriesOpen = ref(false);
      const newCategoryName = ref('');
      const newCategoryIcon = ref('folder');
      const editingCategoryId = ref(null);
      const editingCategoryName = ref('');

      const categoryPresets = [
        { name: 'Singleplayer', icon: 'user' },
        { name: 'Multiplayer / Online', icon: 'users' },
        { name: 'Jogando com Amigos', icon: 'heart' },
        { name: 'Portáteis / Viagem', icon: 'gamepad-2' },
        { name: 'Campanha Principal', icon: 'sword' },
        { name: 'Casuais / Relax', icon: 'coffee' },
        { name: 'Rumo à Platina', icon: 'trophy' },
        { name: 'Nintendo Switch 2', icon: 'gamepad-2' }
      ];

      // Modais
      const isAddEditOpen = ref(false);
      const isQuickFinishOpen = ref(false);
      const isBackupOpen = ref(false);
      const isDeleteConfirmOpen = ref(false);
      const isDetailOpen = ref(false);
      const isClearAllModalOpen = ref(false);
      const isScraperModalOpen = ref(false);
      const isScraperPickerOpen = ref(false);
      const isProfileOpen = ref(false);
      const isEditProfileOpen = ref(false);
      const isTop5ModalOpen = ref(false);
      const isConsolesModalOpen = ref(false);
      const isSetupModalOpen = ref(false);
      const isResetProfileConfirmOpen = ref(false);
      const isAboutOpen = ref(false);
      const appVersion = ref('Cecilia v1.1');
      const appVersionDisplay = ref('Cecilia v1.1');
      const isToolsMenuOpen = ref(false);
      const isNowPlayingMenuOpen = ref(false);
      const isShareModalOpen = ref(false);
      const isPickFinishedGameOpen = ref(false);
      const pickFinishedSearchQuery = ref('');

      // Estado de Nuvem, Autenticação e Sincronização Supabase (GitHub Pages + Nuvem)
      const isCloudModalOpen = ref(false);
      const cloudModalTab = ref('login'); // 'login' | 'register' | 'forgot' | 'reset_password' | 'account' | 'config'
      const landingAuthTab = ref('login'); // 'login' | 'register' | 'forgot'
      const hasEnteredLocalGuestMode = ref(false);
      const cloudUser = ref(null);
      const isCloudLoading = ref(false);
      const isCloudSyncing = ref(false);
      let isAppInitializing = true;
      let isApplyingCloudSync = false;
      const lastCloudSync = ref(window.SupabaseService ? window.SupabaseService.getLastSyncTime() : null);
      const cloudAutoSyncEnabled = ref(localStorage.getItem('nota11_cloud_autosync') !== 'false');
      const cloudErrorMessage = ref('');
      const cloudSuccessMessage = ref('');
      const cloudAuthForm = ref({
        displayName: '',
        email: '',
        password: '',
        confirmPassword: '',
        showPassword: false,
        acceptPrivacyPolicy: false
      });
      const isPrivacyModalOpen = ref(false);
      const isDeletingOwnCloudData = ref(false);
      const cloudResetForm = ref({
        password: '',
        confirmPassword: '',
        showPassword: false
      });
      const cloudChangePasswordForm = ref({
        password: '',
        confirmPassword: '',
        showPassword: false
      });
      const cloudConfigForm = ref({
        url: window.SupabaseService ? window.SupabaseService.getConfig().url : '',
        anonKey: window.SupabaseService ? window.SupabaseService.getConfig().anonKey : '',
        isTesting: false,
        testResult: null
      });

      // Estado de Perfil Público / Visualização de Outro Usuário
      const isPublicViewMode = ref(false);
      const publicProfileIdentifier = ref('');
      const publicProfileOwnerName = ref('');
      const publicProfileUserId = ref('');
      const publicProfileHandle = ref('');
      const isPublicLoading = ref(false);
      const publicProfileError = ref('');
      const ownAccountSnapshot = ref(null);

      const isVisitorPublicView = computed(() => isPublicViewMode.value && !cloudUser.value);
      const isLoggedInViewingOther = computed(() => isPublicViewMode.value && Boolean(cloudUser.value));
      const headerUserProfile = computed(() => {
        if (isLoggedInViewingOther.value && ownAccountSnapshot.value && ownAccountSnapshot.value.userProfile) {
          return ownAccountSnapshot.value.userProfile;
        }
        return userProfile.value;
      });

      const getCleanBasePath = () => {
        let path = window.location.pathname || '/';
        path = path.replace(/\/(index|404)\.html$/i, '');
        path = path.replace(/\/@[^/]*\/?$/i, '');
        const segs = path.split('/').filter(Boolean);
        if (segs.length >= 1 && segs[0].toLowerCase() === 'nota11') {
          return '/Nota11/';
        }
        return '/';
      };

      const pushOrReplaceBrowserUrl = (nextPath, replace = false) => {
        try {
          if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') return;
          if (!window.history || typeof window.history.pushState !== 'function') return;
          if (window.location.pathname + window.location.search === nextPath) return;
          if (replace) {
            window.history.replaceState({ nota11Path: nextPath }, '', nextPath);
          } else {
            window.history.pushState({ nota11Path: nextPath }, '', nextPath);
          }
        } catch (e) {}
      };

      const ownAppUrl = computed(() => {
        if (window.location.protocol === 'file:') {
          return window.location.href.split('?')[0].split('#')[0];
        }
        return window.location.origin + getCleanBasePath();
      });

      const normalizeProfileHandleForUrl = (raw) => {
        if (window.FeedService && typeof window.FeedService.normalizeHandle === 'function') {
          return window.FeedService.normalizeHandle(raw);
        }
        return String(raw || '').trim().toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9._-]/g, '').slice(0, 24);
      };

      const publicProfileShareUrl = computed(() => {
        const hasSync = Boolean(lastCloudSync.value || (window.SupabaseService && window.SupabaseService.getLastSyncTime()));
        if (!hasSync) return '';

        const prof = headerUserProfile.value || {};
        const nick = (prof.nickname ? prof.nickname : '').trim();
        const nm = (prof.name ? prof.name : '').trim();
        const cleanHandle = normalizeProfileHandleForUrl(nick || nm) || (cloudUser.value ? cloudUser.value.id : '');
        if (!cleanHandle) return '';

        if (window.location.protocol === 'file:') {
          return `${ownAppUrl.value}?u=${encodeURIComponent(cleanHandle)}&page=profile`;
        }
        return `${window.location.origin}${getCleanBasePath()}@${encodeURIComponent(cleanHandle)}`;
      });

      const publicProfileQueryUrl = computed(() => {
        return publicProfileShareUrl.value;
      });

      const copyPublicProfileUrl = async () => {
        const url = publicProfileShareUrl.value;
        if (!url) {
          showToast('Faça o upload da sua lista para a nuvem para gerar o link público.', 'warning');
          return;
        }

        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(url);
          } else {
            const ta = document.createElement('textarea');
            ta.value = url;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
          }
          showToast('Link do perfil público copiado! Compartilhe com seus amigos.', 'success');
        } catch (err) {
          showToast('Erro ao copiar link: ' + err.message, 'error');
        }
      };

      const loadPublicProfile = async (identifier) => {
        isPublicLoading.value = true;
        publicProfileError.value = '';
        try {
          if (!window.SupabaseService) {
            throw new Error('Serviço de nuvem Supabase indisponível no momento.');
          }
          const cleanId = String(identifier || '').trim();
          if (!cleanId) {
            publicProfileError.value = 'Nenhum identificador de perfil informado.';
            return false;
          }

          const publicData = await window.SupabaseService.loadPublicUserData(cleanId);
          if (!publicData) {
            publicProfileError.value = `O perfil "${cleanId}" não foi encontrado na nuvem ou ainda não sincronizou seus dados.`;
            return false;
          }

          const rawGames = Array.isArray(publicData.games) ? publicData.games : [];
          games.value = rawGames.map(g => {
            let platform = (g.platform || 'PC').trim();
            const pLow = platform.toLowerCase();
            if (pLow === 'pc (windows / steam)' || pLow === 'pc / steam' || pLow === 'pc (windows)' || pLow === 'pc(windows/steam)') {
              platform = 'PC';
            }

            let normalizedStatus = 'Zerado';
            const rawStatus = (g.status || '').toString().trim().toLowerCase();
            if (rawStatus === 'backlog' || rawStatus === 'fila' || rawStatus === 'quero jogar') {
              normalizedStatus = 'Backlog';
            } else if (rawStatus === 'zerado' || rawStatus === 'concluído' || rawStatus === 'concluido' || rawStatus === 'completed' || rawStatus === 'finished') {
              normalizedStatus = 'Zerado';
            } else if (rawStatus === 'jogando' || rawStatus === 'playing' || rawStatus === 'nowplaying') {
              const hasCompletionData = Boolean(
                g.completionDate ||
                g.completionYear ||
                (g.rating !== null && g.rating !== undefined && Number(g.rating) > 0)
              );
              if (Boolean(g.isNowPlaying) && hasCompletionData) {
                normalizedStatus = 'Zerado';
              } else {
                normalizedStatus = 'Jogando';
              }
            } else if (g.status) {
              normalizedStatus = g.status;
            } else if (Boolean(g.isNowPlaying)) {
              normalizedStatus = 'Jogando';
            }

            const condition = StorageService ? StorageService.normalizeCompletionCondition(g.completionCondition, Boolean(g.isPlatinum)) : (g.completionCondition || (g.isPlatinum ? 'Platinado/Perfeitos' : 'Condição Padrão'));
            const isPlat = condition === 'Platinado/Perfeitos';
            const pt = parsePlaytimeInput(g.playtime || g.playtimeHours || 0);
            const isZerado = normalizedStatus === 'Zerado';
            const year = isZerado ? (StorageService ? StorageService.extractCompletionYear(g.completionDate, g.completionYear) : (g.completionYear || null)) : null;
            const isNowPlayingFinal = normalizedStatus === 'Jogando' || (isZerado && Boolean(g.isNowPlaying));

            return {
              ...g,
              platform,
              status: normalizedStatus,
              rating: isZerado && g.rating !== undefined && g.rating !== null ? Math.max(1, Math.min(11, Number(g.rating))) : null,
              completionDate: isZerado ? (g.completionDate || null) : null,
              completionYear: year,
              playtime: pt.str,
              playtimeHours: pt.hours,
              genre: g.genre || '',
              completionCondition: condition,
              isHandheld: Boolean(g.isHandheld),
              isEarlyAccess: Boolean(g.isEarlyAccess),
              isRecomp: Boolean(g.isRecomp),
              isReleaseDateOnly: Boolean(g.isReleaseDateOnly),
              isPlatinum: isPlat,
              isReplay: Boolean(g.isReplay),
              isNowPlaying: isNowPlayingFinal,
              priority: g.priority || null,
              playingCategory: g.playingCategory || null
            };
          });

          if (publicData.profile && typeof publicData.profile === 'object') {
            userProfile.value = {
              ...DEFAULT_PROFILE,
              ...publicData.profile,
              top5GameIds: Array.isArray(publicData.profile.top5GameIds) ? publicData.profile.top5GameIds : (Array.isArray(publicData.profile.top5Games) ? publicData.profile.top5Games.map(g => typeof g === 'string' ? g : g?.id).filter(Boolean) : []),
              top5Games: Array.isArray(publicData.profile.top5Games) ? publicData.profile.top5Games : [],
              myConsoles: typeof publicData.profile.myConsoles === 'string' ? publicData.profile.myConsoles : (Array.isArray(publicData.profile.myConsoles) ? publicData.profile.myConsoles.join('\n') : ''),
              mySetup: typeof publicData.profile.mySetup === 'string' ? publicData.profile.mySetup : '',
              socialTwitter: typeof publicData.profile.socialTwitter === 'string' ? publicData.profile.socialTwitter.trim() : '',
              socialInstagram: typeof publicData.profile.socialInstagram === 'string' ? publicData.profile.socialInstagram.trim() : '',
              socialWebsite: typeof publicData.profile.socialWebsite === 'string' ? publicData.profile.socialWebsite.trim() : '',
              socialSteam: typeof publicData.profile.socialSteam === 'string' ? publicData.profile.socialSteam.trim() : '',
              socialTwitch: typeof publicData.profile.socialTwitch === 'string' ? publicData.profile.socialTwitch.trim() : '',
              socialDiscord: typeof publicData.profile.socialDiscord === 'string' ? publicData.profile.socialDiscord.trim() : '',
              socialYoutube: typeof publicData.profile.socialYoutube === 'string' ? publicData.profile.socialYoutube.trim() : ''
            };
            publicProfileOwnerName.value = userProfile.value.nickname || userProfile.value.name || cleanId;
          } else {
            publicProfileOwnerName.value = cleanId;
          }

          if (Array.isArray(publicData.playingCategories)) {
            playingCategories.value = publicData.playingCategories;
          }

          publicProfileUserId.value = publicData.userId || '';
          publicProfileHandle.value = publicData.handle
            || normalizeProfileHandleForUrl(userProfile.value.nickname || userProfile.value.name)
            || cleanId.replace(/^@+/, '');
          loadViewedProfileFollowCounts(publicProfileUserId.value);
          document.title = `Nota 11 - @${publicProfileHandle.value || publicProfileOwnerName.value}`;
          return true;
        } catch (err) {
          console.error('[loadPublicProfile] Erro:', err);
          publicProfileError.value = err.message || 'Falha ao carregar perfil público.';
          return false;
        } finally {
          isPublicLoading.value = false;
          nextTick(() => refreshLucideIcons());
        }
      };

      // Estado da Integração HowLongToBeat (HLTB)
      const isHltbModalOpen = ref(false);
      const isHltbSyncing = ref(false);
      const isHltbSingleLoading = ref(false);
      const hltbSyncFinished = ref(false);
      const hltbProgressPercent = ref(0);
      const hltbCurrentGameTitle = ref('');
      const hltbStats = ref({ total: 0, processed: 0, updated: 0, skipped: 0, failed: 0 });
      const hltbSyncLogs = ref([]);
      const isHltbCancelled = ref(false);
      const hltbConnectionStatus = ref(null);

      const hltbEligibleGames = computed(() => {
        return window.HltbService ? window.HltbService.getEligibleGames(games.value) : [];
      });
      const hltbEligibleCount = computed(() => hltbEligibleGames.value.length);

      // Estado do Modo de Edição Massiva
      const isBatchEditMode = ref(false);
      const batchOperation = ref('replace_with_release_date');
      const selectedBatchGameIds = ref([]);
      const isBatchExecuting = ref(false);
      const isBatchConfirmOpen = ref(false);
      const batchProgress = ref({ current: 0, total: 0, message: '' });

      // Estado do Gerador de Snapshots (Compartilhamento PNG)
      const currentCalendarMonth = new Date().getMonth() + 1;
      const shareSnapshotType = ref('nowPlaying'); // 'nowPlaying' | 'year' | 'stats' | 'game'
      const shareSelectedYear = ref(currentCalendarYear);
      const shareSelectedMonth = ref('ALL'); // 'ALL' | 1..12
      const shareSelectedGameId = ref(null);
      const isFinishSharePromptOpen = ref(false);
      const recentlyFinishedGame = ref(null);
      const shareTheme = ref('gold'); // 'gold' | 'steam' | 'emerald' | 'purple'
      const shareShowStats = ref(true);
      const shareShowProfile = ref(true);
      const shareShowDates = ref(true);
      const shareShowHighlights = ref(true);
      const savedShareFormat = (typeof localStorage !== 'undefined' && localStorage.getItem('nota11_share_format')) || '';
      const shareFormat = ref(['landscape', 'story'].includes(savedShareFormat) ? savedShareFormat : (isNarrowScreen.value ? 'story' : 'landscape'));
      const setShareFormat = (fmt) => {
        const valid = fmt === 'story' ? 'story' : 'landscape';
        shareFormat.value = valid;
        try { localStorage.setItem('nota11_share_format', valid); } catch (e) {}
      };
      const isGeneratingSnapshot = ref(false);
      const snapshotCoverMap = ref({});
      const isPreloadingSnapshotCovers = ref(false);
      const snapshotPreviewScale = ref(1);
      const snapshotScaledHeight = ref(0);
      const readySnapshotFile = ref(null);
      const readySnapshotUrl = ref('');
      const snapshotNeedsGestureTap = ref(false);
      const canNativeShareFiles = computed(() => {
        return typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File !== 'undefined';
      });

      // Estado da Funcionalidade "Retrospectiva Anual" (Stories 1080x1920 Multi-Telas)
      const isRetrospectivaOpen = ref(false);
      const retroYear = ref(currentCalendarYear);
      const retroSortMode = ref('chronological'); // 'chronological' | 'chronologicalDesc' | 'releaseYear' | 'rating'
      const retroTheme = ref('wrapped'); // 'wrapped' | 'gold' | 'steam' | 'emerald' | 'purple'
      const retroSlideIndex = ref(0);
      const retroPreviewScale = ref(0.32);
      const retroShowSafeGuides = ref(false);
      const isRetroExportCapturing = ref(false);
      const isRetroGenerating = ref(false);
      const retroProgressText = ref('');
      const retroCoverMap = ref({});
      const isPreloadingRetroCovers = ref(false);
      const retroTouchStartX = ref(0);
      const isDecemberSeason = computed(() => currentCalendarMonth === 12);

      // Estado da Aba "Coleção" + Importação de Lista + Roleta de Jogos (Etapa 1)
      const COLLECTION_STORES = [
        'Steam',
        'GOG',
        'Epic Games',
        'PlayStation Store',
        'Xbox / Game Pass',
        'Nintendo eShop',
        'Físico',
        'Outra'
      ];
      const collectionGames = ref([]);
      const collectionSearch = ref('');
      const collectionPlatformFilter = ref('ALL');
      const collectionStoreFilter = ref('ALL');
      const collectionStatusFilter = ref('ALL'); // 'ALL' | 'unplayed' | 'tracked'
      const collectionSort = ref('addedDesc'); // 'addedDesc' | 'titleAsc' | 'platformAsc'
      const collectionVisibleLimit = ref(48);
      const collectionLayout = ref((typeof localStorage !== 'undefined' && localStorage.getItem('nota11_collection_layout')) || 'grid'); // 'grid' | 'table'
      const setCollectionLayout = (layout) => {
        const valid = layout === 'table' ? 'table' : 'grid';
        collectionLayout.value = valid;
        try { localStorage.setItem('nota11_collection_layout', valid); } catch (e) {}
        nextTick(() => refreshLucideIcons());
      };
      const isCollectionClearConfirmOpen = ref(false);

      // Modal Adicionar / Editar item da Coleção
      const isCollectionFormOpen = ref(false);
      const isCollectionEditMode = ref(false);
      const collectionForm = ref({
        id: null,
        title: '',
        platform: 'PC',
        store: 'Steam',
        coverUrl: '',
        externalId: ''
      });
      const collectionCoverSearchLoading = ref(false);
      const collectionCoverCandidates = ref([]);

      // Modal Importação em Massa da Coleção (Steam / GOG / Texto / CSV / JSON)
      const isCollectionImportOpen = ref(false);
      const collectionImportMode = ref('steam'); // 'steam' | 'gog' | 'text' | 'file'
      const collectionImportText = ref('');
      const collectionImportDefaultPlatform = ref('PC');
      const collectionImportDefaultStore = ref('Steam');
      const collectionImportSkipDuplicates = ref(true);
      const collectionImportPreview = ref([]);
      const collectionImportStats = ref({ totalParsed: 0, duplicates: 0, newCount: 0 });
      const collectionImportFileName = ref('');

      // Estado de Sincronização Automática Steam & GOG (Etapa 2)
      const steamImportProfile = ref('');
      const steamImportApiKey = ref('');
      const gogImportUsername = ref('');
      const isStoreSyncLoading = ref(false);
      const storeSyncLoadingText = ref('');
      const storeSyncStatusMsg = ref('');
      const storeSyncErrorMsg = ref('');
      const storeSyncNeedsDeploy = ref(false);
      const storeProxyStatus = ref({
        checked: false,
        available: false,
        mode: 'checking', // 'checking' | 'native' | 'edge' | 'unavailable'
        hasServerSteamKey: false,
        isNotDeployed: false,
        error: ''
      });

      // Enriquecimento de Capas da Coleção em Lote (IGDB)
      const isCollectionEnrichingCovers = ref(false);
      const collectionEnrichCancelRequested = ref(false);
      const collectionEnrichProgress = ref({ done: 0, total: 0, updated: 0, currentTitle: '' });

      // Modal Roleta de Jogos ("O que jogar agora?")
      const isRouletteOpen = ref(false);
      const roulettePlatformFilter = ref('ALL');
      const rouletteStoreFilter = ref('ALL');
      const rouletteExcludeFinished = ref(true);
      const rouletteExcludePlaying = ref(true);
      const rouletteExcludeBacklog = ref(false);
      const isRouletteSpinning = ref(false);
      const rouletteCurrentItem = ref(null);
      const rouletteWinner = ref(null);
      const rouletteHistoryIds = ref([]);
      let _rouletteTimer = null;

      const MONTH_NAMES = [
        { value: 1, name: 'Janeiro', short: 'Jan' },
        { value: 2, name: 'Fevereiro', short: 'Fev' },
        { value: 3, name: 'Março', short: 'Mar' },
        { value: 4, name: 'Abril', short: 'Abr' },
        { value: 5, name: 'Maio', short: 'Mai' },
        { value: 6, name: 'Junho', short: 'Jun' },
        { value: 7, name: 'Julho', short: 'Jul' },
        { value: 8, name: 'Agosto', short: 'Ago' },
        { value: 9, name: 'Setembro', short: 'Set' },
        { value: 10, name: 'Outubro', short: 'Out' },
        { value: 11, name: 'Novembro', short: 'Nov' },
        { value: 12, name: 'Dezembro', short: 'Dez' }
      ];

      const getGameCompletionDateInfo = (game) => {
        if (!game) return { year: null, month: null };
        if (!game.isReleaseDateOnly && game.completionDate && typeof game.completionDate === 'string') {
          const s = game.completionDate.trim();
          const mIso = s.match(/^(\d{4})[-/](\d{1,2})/);
          if (mIso) {
            return {
              year: parseInt(mIso[1], 10),
              month: parseInt(mIso[2], 10)
            };
          }
          const mBr = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
          if (mBr) {
            return {
              year: parseInt(mBr[3], 10),
              month: parseInt(mBr[2], 10)
            };
          }
          if (s.includes('T')) {
            const parts = s.split('T')[0].split('-');
            if (parts.length >= 2) {
              return {
                year: parseInt(parts[0], 10),
                month: parseInt(parts[1], 10)
              };
            }
          }
        }
        const y = game.completionYear || (StorageService ? StorageService.extractCompletionYear(game.completionDate, game.completionYear) : null);
        return {
          year: y ? Number(y) : null,
          month: null
        };
      };

      // Perfil do Usuário
      const userProfile = ref(StorageService ? StorageService.loadUserProfile() : (window.DEFAULT_PROFILE || {
        name: 'Jogador',
        nickname: 'Gamer Master',
        avatarUrl: '',
        bannerUrl: '',
        bannerPositionY: 50,
        bio: 'Registro pessoal de jogos concluídos, tempos e avaliações.',
        favoritePlatform: 'PC',
        favoriteGenre: '',
        top5GameIds: [],
        top5Games: [],
        myConsoles: '',
        mySetup: '',
        socialTwitter: '',
        socialInstagram: '',
        socialWebsite: '',
        socialSteam: '',
        socialTwitch: '',
        socialDiscord: '',
        socialYoutube: ''
      }));

      const editProfileForm = ref({
        name: userProfile.value.name || '',
        nickname: userProfile.value.nickname || '',
        avatarUrl: userProfile.value.avatarUrl || '',
        bannerUrl: userProfile.value.bannerUrl || '',
        bannerPositionY: userProfile.value.bannerPositionY ?? 50,
        bio: userProfile.value.bio || '',
        favoritePlatform: userProfile.value.favoritePlatform || 'PC',
        favoriteGenre: userProfile.value.favoriteGenre || '',
        socialTwitter: userProfile.value.socialTwitter || '',
        socialInstagram: userProfile.value.socialInstagram || '',
        socialWebsite: userProfile.value.socialWebsite || '',
        socialSteam: userProfile.value.socialSteam || '',
        socialTwitch: userProfile.value.socialTwitch || '',
        socialDiscord: userProfile.value.socialDiscord || '',
        socialYoutube: userProfile.value.socialYoutube || ''
      });

      // Informações de Armazenamento e Cache Local (incluindo tamanho das capas)
      const storageInfo = ref(StorageService ? StorageService.getStorageUsage(games.value, userProfile.value) : { totalFormatted: '0 KB', percentUsed: 0, coversFilesFormatted: '0 KB' });
      const refreshStorageInfo = () => {
        if (StorageService) {
          storageInfo.value = StorageService.getStorageUsage(games.value, userProfile.value);
        }
      };

      // IGDB State (Baixador de Capas & Metadados Oficial)
      const igdbForm = ref({
        clientId: settings.value.igdb_client_id || '',
        clientSecret: settings.value.igdb_client_secret || '',
        accessToken: settings.value.igdb_access_token || '',
        proxy: settings.value.igdb_proxy || '',
        scanMode: 'missing_only', // 'missing_only' | 'replace_all'
        targetMode: 'covers_and_genres', // 'covers_and_genres' | 'genres_only' | 'covers_only'
        rememberCredentials: true,
        showAdvanced: false
      });

      const scraperForm = igdbForm; // Alias para templates e compatibilidade

      const scraperState = ref({
        isRunning: false,
        shouldCancel: false,
        total: 0,
        current: 0,
        successCount: 0,
        skippedCount: 0,
        failedCount: 0,
        currentGameTitle: '',
        log: [],
        isFinished: false
      });

      const singleScraperState = ref({
        isSearching: false,
        query: '',
        candidates: []
      });

      // Formulários e Itens Ativos
      const gameToFinish = ref(null);
      const quickFinishForm = ref({
        dateMode: 'exact',
        completionDate: new Date().toISOString().split('T')[0],
        completionYear: new Date().getFullYear(),
        isReleaseDateOnly: false,
        releaseYear: null,
        playtime: '00:00:00',
        playtimeHours: 0,
        rating: 10,
        completionCondition: 'Condição Padrão',
        isHandheld: false,
        isEarlyAccess: false,
        isRecomp: false,
        isPlatinum: false,
        isReplay: false,
        keepPlaying: false,
        genre: ''
      });

      const isEditMode = ref(false);
      const hasSavedDraft = ref(false);
      const gameForm = ref({
        id: null,
        title: '',
        platform: 'PC - Computador',
        genre: '',
        status: 'Zerado',
        rating: 10,
        dateMode: 'exact',
        completionDate: new Date().toISOString().split('T')[0],
        completionYear: new Date().getFullYear(),
        isReleaseDateOnly: false,
        releaseYear: null,
        playtime: '00:00:00',
        playtimeHours: 0,
        completionCondition: 'Condição Padrão',
        isHandheld: false,
        isEarlyAccess: false,
        isRecomp: false,
        isPlatinum: false,
        isReplay: false,
        isNowPlaying: false,
        priority: '',
        playingCategory: null,
        coverUrl: '',
        igdbId: ''
      });

      const gameToDelete = ref(null);
      const detailGame = ref(null);

      // Abas de Backup
      const activeBackupTab = ref('csv');

      // Toasts
      const toasts = ref([]);

      // =======================================================================
      // PLATAFORMAS COMPLETAS (DA 1ª GERAÇÃO AO PC E PORTÁTEIS)
      // =======================================================================
      const platformCategories = [
        {
          group: 'PC & Portáteis PC',
          items: [
            'PC - Computador',
            'PC - Steam Deck',
            'PC - Rog Ally',
            'Mac / Apple Silicon',
            'Linux'
          ]
        },
        {
          group: '9ª Geração (Atuais)',
          items: [
            'PlayStation 5',
            'Xbox Series X/S',
            'Nintendo Switch',
            'Nintendo Switch 2'
          ]
        },
        {
          group: '8ª Geração',
          items: [
            'PlayStation 4',
            'Xbox One',
            'Nintendo Wii U',
            'Nintendo 3DS / 2DS',
            'PlayStation Vita'
          ]
        },
        {
          group: '7ª Geração',
          items: [
            'PlayStation 3',
            'Xbox 360',
            'Nintendo Wii',
            'Nintendo DS',
            'PlayStation Portable (PSP)'
          ]
        },
        {
          group: '6ª Geração',
          items: [
            'PlayStation 2 (PS2)',
            'Xbox (Clássico)',
            'Nintendo GameCube',
            'Sega Dreamcast',
            'Game Boy Advance (GBA)'
          ]
        },
        {
          group: '5ª Geração (32/64 Bits)',
          items: [
            'PlayStation 1 (PS1)',
            'Nintendo 64 (N64)',
            'Sega Saturn',
            'Game Boy Color (GBC)'
          ]
        },
        {
          group: '4ª Geração (16 Bits)',
          items: [
            'Super Nintendo (SNES)',
            'Sega Mega Drive / Genesis',
            'Neo Geo AES/CD',
            'Game Boy (Clássico)',
            'Sega Game Gear'
          ]
        },
        {
          group: '3ª Geração (8 Bits)',
          items: [
            'Nintendo Entertainment System (NES / Famicom)',
            'Sega Master System',
            'Atari 7800'
          ]
        },
        {
          group: '1ª e 2ª Gerações (Era Clássica)',
          items: [
            'Atari 2600',
            'Atari 5200',
            'ColecoVision',
            'Intellivision',
            'Magnavox Odyssey'
          ]
        },
        {
          group: 'Smartphones & Outros',
          items: [
            'Android',
            'iOS (iPhone / iPad)',
            'Emuladores / RetroArch',
            'Outra Plataforma'
          ]
        }
      ];

      const defaultPlatforms = computed(() => {
        const list = [];
        platformCategories.forEach(cat => list.push(...cat.items));
        return list;
      });

      // =======================================================================
      // FUNÇÕES AUXILIARES DE PARSER & FORMATAÇÃO DE TEMPO XX:XX:XX
      // =======================================================================
      const parsePlaytimeInput = (val) => {
        if (!StorageService) {
          return { str: '00:00:00', hours: 0 };
        }
        const formatted = StorageService.formatPlaytimeToHHMMSS(val);
        const hours = StorageService.playtimeToHours(formatted);
        return { str: formatted, hours };
      };

      const parsePlaytimeToHours = (val) => {
        if (!val) return 0;
        if (typeof val === 'number') return val;
        const pt = parsePlaytimeInput(val);
        return pt.hours || 0;
      };

      // =======================================================================
      // LIFECYCLE & INICIALIZAÇÃO
      // =======================================================================
      const loadActiveProfileData = () => {
        if (!StorageService) return;
        const savedGames = StorageService.loadGames();
        games.value = (savedGames || []).map(g => {
          const pt = parsePlaytimeInput(g.playtime || g.playtimeHours || 0);
          const condition = StorageService.normalizeCompletionCondition(g.completionCondition, Boolean(g.isPlatinum));
          const isZerado = g.status === 'Zerado';
          const year = isZerado ? StorageService.extractCompletionYear(g.completionDate, g.completionYear) : null;
          return {
            ...g,
            playtime: pt.str,
            playtimeHours: pt.hours,
            genre: g.genre || '',
            completionYear: year,
            completionCondition: condition,
            isHandheld: Boolean(g.isHandheld),
            isEarlyAccess: Boolean(g.isEarlyAccess),
            isRecomp: Boolean(g.isRecomp),
            isReleaseDateOnly: Boolean(g.isReleaseDateOnly),
            isPlatinum: condition === 'Platinado/Perfeitos',
            isReplay: Boolean(g.isReplay),
            isNowPlaying: g.status === 'Jogando' || (isZerado && Boolean(g.isNowPlaying))
          };
        });

        userProfile.value = StorageService.loadUserProfile();
        settings.value = StorageService.loadSettings();
        playingCategories.value = StorageService.getPlayingCategories();
        collectionGames.value = StorageService.loadCollection ? StorageService.loadCollection() : [];

        editProfileForm.value = {
          name: userProfile.value.name || '',
          nickname: userProfile.value.nickname || '',
          avatarUrl: userProfile.value.avatarUrl || '',
          bannerUrl: userProfile.value.bannerUrl || '',
          bannerPositionY: userProfile.value.bannerPositionY ?? 50,
          bio: userProfile.value.bio || '',
          favoritePlatform: userProfile.value.favoritePlatform || 'PC',
          favoriteGenre: userProfile.value.favoriteGenre || '',
          socialTwitter: userProfile.value.socialTwitter || '',
          socialInstagram: userProfile.value.socialInstagram || '',
          socialWebsite: userProfile.value.socialWebsite || '',
          socialSteam: userProfile.value.socialSteam || '',
          socialTwitch: userProfile.value.socialTwitch || '',
          socialDiscord: userProfile.value.socialDiscord || '',
          socialYoutube: userProfile.value.socialYoutube || ''
        };

        igdbForm.value.clientId = settings.value.igdb_client_id || '';
        igdbForm.value.clientSecret = settings.value.igdb_client_secret || '';
        igdbForm.value.accessToken = settings.value.igdb_access_token || '';
        igdbForm.value.proxy = settings.value.igdb_proxy || '';

        refreshStorageInfo();
        nextTick(() => refreshLucideIcons());
      };

      const closeAllModals = () => {
        isAddEditOpen.value = false;
        isQuickFinishOpen.value = false;
        isBackupOpen.value = false;
        isDeleteConfirmOpen.value = false;
        isDetailOpen.value = false;
        isClearAllModalOpen.value = false;
        isScraperModalOpen.value = false;
        isScraperPickerOpen.value = false;
        isProfileOpen.value = false;
        isEditProfileOpen.value = false;
        isResetProfileConfirmOpen.value = false;
        isTop5ModalOpen.value = false;
        isConsolesModalOpen.value = false;
        isSetupModalOpen.value = false;
        isAboutOpen.value = false;
        isCloudModalOpen.value = false;
        isToolsMenuOpen.value = false;
        isNowPlayingMenuOpen.value = false;
        isNowPlayingLayoutMenuOpen.value = false;
        isBacklogLayoutMenuOpen.value = false;
        isManagePlayingCategoriesOpen.value = false;
        isShareModalOpen.value = false;
        isRetrospectivaOpen.value = false;
        isCollectionFormOpen.value = false;
        isCollectionImportOpen.value = false;
        isCollectionClearConfirmOpen.value = false;
        isRouletteOpen.value = false;
        isFinishSharePromptOpen.value = false;
        isPickFinishedGameOpen.value = false;
        isEnrichCatalogModalOpen.value = false;
        isZeradosFilterSheetOpen.value = false;
        mobileActionGame.value = null;
        gameToFinish.value = null;
        recentlyFinishedGame.value = null;
        gameToDelete.value = null;
        detailGame.value = null;
      };

      const extractPublicSlugFromLocation = () => {
        const urlParams = new URLSearchParams(window.location.search);
        let slug = urlParams.get('u') || urlParams.get('user') || urlParams.get('perfil') || urlParams.get('profile');

        if (!slug && window.location.hash) {
          const hashMatch = window.location.hash.match(/#\/?(?:u\/|@)(.+)/i);
          if (hashMatch) slug = decodeURIComponent(hashMatch[1]);
        }

        if (!slug) {
          const pathSegments = window.location.pathname.split('/').filter(Boolean);
          if (pathSegments.length === 1 && pathSegments[0].startsWith('@')) {
            slug = decodeURIComponent(pathSegments[0].slice(1));
          } else if (pathSegments.length >= 2 && pathSegments[0].toLowerCase() === 'nota11') {
            const candidate = pathSegments[pathSegments.length - 1];
            if (candidate && !candidate.endsWith('.html') && candidate.toLowerCase() !== 'nota11') {
              slug = decodeURIComponent(candidate).replace(/^@+/, '');
            }
          }
        }
        return slug ? String(slug).trim().replace(/^@+/, '') : '';
      };

      const isSelfIdentifier = (identifier) => {
        if (!cloudUser.value || !identifier) return false;
        const clean = String(identifier).trim().replace(/^@+/, '');
        if (!clean) return false;
        if (clean.toLowerCase() === String(cloudUser.value.id).toLowerCase()) return true;
        const prof = headerUserProfile.value || {};
        const myHandle = normalizeProfileHandleForUrl(prof.nickname || prof.name || '');
        const cleanNorm = normalizeProfileHandleForUrl(clean);
        return Boolean(myHandle && cleanNorm && myHandle === cleanNorm);
      };

      const exitViewedProfile = ({ targetPage = null, targetHeroTab = null, updateUrl = true } = {}) => {
        const snap = ownAccountSnapshot.value;
        isPublicViewMode.value = false;
        publicProfileIdentifier.value = '';
        publicProfileOwnerName.value = '';
        publicProfileUserId.value = '';
        publicProfileHandle.value = '';
        publicProfileError.value = '';

        if (snap) {
          games.value = Array.isArray(snap.games) ? snap.games : [];
          collectionGames.value = Array.isArray(snap.collectionGames) ? snap.collectionGames : [];
          userProfile.value = snap.userProfile ? { ...snap.userProfile } : { ...DEFAULT_PROFILE };
          playingCategories.value = Array.isArray(snap.playingCategories) ? snap.playingCategories : [];
          ownAccountSnapshot.value = null;
        } else if (StorageService) {
          loadActiveProfileData();
        }

        document.title = 'Nota 11 - Rastreador de Jogos, Gêneros & Masterpieces';
        if (updateUrl) {
          pushOrReplaceBrowserUrl(getCleanBasePath(), false);
        }

        const nextPage = targetPage || (snap && snap.returnPage) || 'library';
        if (targetHeroTab) {
          heroTab.value = targetHeroTab;
        } else if (nextPage === 'library' && snap && snap.returnHeroTab && !targetPage) {
          heroTab.value = snap.returnHeroTab;
        }
        setActivePage(nextPage);
      };

      const openUserProfileInApp = async (identifier, { page = 'profile', heroTabOverride = null, replaceHistory = false } = {}) => {
        const cleanId = String(identifier || '').trim().replace(/^@+/, '');
        if (!cleanId) return;

        // Fecha modais sociais abertos (ex.: Modal 24 de Seguidores ou Moderação)
        isFollowListModalOpen.value = false;
        isModerationPanelOpen.value = false;

        // Se clicou no próprio perfil estando logado, abre seu perfil editável
        if (isSelfIdentifier(cleanId)) {
          if (isPublicViewMode.value) {
            exitViewedProfile({ targetPage: 'profile', updateUrl: false });
          } else {
            setActivePage('profile');
          }
          const myHandle = normalizeProfileHandleForUrl(
            (headerUserProfile.value && (headerUserProfile.value.nickname || headerUserProfile.value.name)) || ''
          );
          if (myHandle) {
            pushOrReplaceBrowserUrl(`${getCleanBasePath()}@${encodeURIComponent(myHandle)}`, replaceHistory);
          }
          return;
        }

        // Preserva os dados do próprio usuário em memória antes de carregar o perfil de outro jogador
        if (!isPublicViewMode.value) {
          ownAccountSnapshot.value = {
            games: Array.isArray(games.value) ? [...games.value] : [],
            collectionGames: Array.isArray(collectionGames.value) ? [...collectionGames.value] : [],
            userProfile: { ...(userProfile.value || DEFAULT_PROFILE) },
            playingCategories: Array.isArray(playingCategories.value) ? [...playingCategories.value] : [],
            returnPage: activePage.value || 'activity',
            returnHeroTab: heroTab.value || 'finished'
          };
        }

        // Coleção é estritamente privada: limpa da visualização ao visitar outro perfil
        collectionGames.value = [];
        isPublicViewMode.value = true;
        publicProfileIdentifier.value = cleanId;
        const ok = await loadPublicProfile(cleanId);

        if (!ok) {
          // Se estiver logado navegando internamente e o perfil não existir, volta com toast amigável
          if (cloudUser.value && ownAccountSnapshot.value) {
            const errMsg = publicProfileError.value || 'Perfil não encontrado ou ainda não sincronizado.';
            exitViewedProfile({ updateUrl: false });
            showToast(errMsg, 'warning');
          }
          return;
        }

        const cleanHandle = publicProfileHandle.value || cleanId;
        pushOrReplaceBrowserUrl(`${getCleanBasePath()}@${encodeURIComponent(cleanHandle)}`, replaceHistory);

        if (heroTabOverride && heroTabOverride !== 'collection') {
          setHeroTab(heroTabOverride);
        } else if (heroTab.value === 'collection') {
          setHeroTab(nowPlayingGames.value.length > 0 ? 'nowPlaying' : 'finished');
        }
        setActivePage(page || 'profile');
        if (page === 'library' && !heroTabOverride && nowPlayingGames.value.length === 0 && finishedGames.value.length > 0) {
          setHeroTab('finished');
        }
      };

      const navigateOwnPage = (page) => {
        if (isPublicViewMode.value) {
          // Logado sempre volta para sua própria conta; visitante só sai ao clicar em Atividade ou Entrar
          if (cloudUser.value || page === 'activity') {
            exitViewedProfile({ targetPage: page, updateUrl: true });
            return;
          }
        }
        if (page !== 'profile' && window.location.pathname.includes('/@')) {
          pushOrReplaceBrowserUrl(getCleanBasePath(), false);
        }
        setActivePage(page);
      };

      const switchViewedProfilePage = (page) => {
        if (!isPublicViewMode.value) {
          setActivePage(page);
          return;
        }
        if (page === 'library') {
          if (heroTab.value === 'collection') {
            setHeroTab(nowPlayingGames.value.length > 0 ? 'nowPlaying' : 'finished');
          } else if (nowPlayingGames.value.length === 0 && finishedGames.value.length > 0) {
            setHeroTab('finished');
          }
        }
        setActivePage(page);
      };

      onMounted(async () => {
        // 1. Carrega armazenamento local sempre primeiro (para preservar conta local e permitir login transparente)
        if (StorageService) {
          await StorageService.initNativeStorage();
          loadActiveProfileData();

          // Conecta listener de alterações locais para auto-sync com Supabase (bloqueado ao ver outro perfil)
          StorageService.onDataChanged = () => {
            if (isPublicViewMode.value) return;
            const hasAnyLocalData = Boolean(
              (games.value && games.value.length > 0) ||
              (collectionGames.value && collectionGames.value.length > 0)
            );
            if (cloudUser.value && cloudAutoSyncEnabled.value && !isCloudSyncing.value && hasAnyLocalData) {
              debouncedCloudSync();
            }
          };
        }

        // 2. Verifica se a URL contém identificador de perfil (/@handle, ?u=... ou /Nota11/<slug>)
        const urlParams = new URLSearchParams(window.location.search);
        const publicSlug = extractPublicSlugFromLocation();

        // 3. Inicializa autenticação Supabase (aguarda se houver publicSlug para saber se é Logado ou Visitante)
        if (window.SupabaseService) {
          if (publicSlug) {
            await initSupabaseAuth();
          } else {
            initSupabaseAuth();
          }

          // Listener de retorno à aba/foco para checagem e sincronização automática
          let _lastFocusSyncCheck = 0;
          const checkSyncOnFocus = () => {
            if (isPublicViewMode.value) return;
            if (!cloudUser.value || !cloudAutoSyncEnabled.value || isCloudSyncing.value || isAppInitializing) return;
            const now = Date.now();
            if (now - _lastFocusSyncCheck < 5000) return;
            _lastFocusSyncCheck = now;
            checkAndSyncCloud({ isManual: false, silent: true });
          };

          window.addEventListener('focus', checkSyncOnFocus);
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
              checkSyncOnFocus();
            }
          });
        }

        // 4. Roteamento inicial: Perfil de usuário (/@handle) vs App principal
        if (publicSlug) {
          const pageParam = (urlParams.get('page') || urlParams.get('p') || '').toLowerCase();
          const tabParam = (urlParams.get('tab') || urlParams.get('aba') || '').toLowerCase();

          let targetPage = 'profile';
          let targetHeroTab = null;
          if (pageParam === 'stats' || pageParam === 'estatisticas') {
            targetPage = 'stats';
          } else if (pageParam === 'library' || pageParam === 'biblioteca' || tabParam === 'backlog' || tabParam === 'jogando' || tabParam === 'nowplaying' || tabParam === 'zerados' || tabParam === 'finished') {
            targetPage = 'library';
            if (tabParam === 'backlog') targetHeroTab = 'backlog';
            else if (tabParam === 'jogando' || tabParam === 'nowplaying') targetHeroTab = 'nowPlaying';
            else if (tabParam === 'zerados' || tabParam === 'finished') targetHeroTab = 'finished';
          }

          await openUserProfileInApp(publicSlug, {
            page: targetPage,
            heroTabOverride: targetHeroTab,
            replaceHistory: true
          });
        } else {
          const pageParam = (urlParams.get('page') || urlParams.get('p') || '').toLowerCase();
          if (pageParam === 'profile' || pageParam === 'perfil') {
            setActivePage('profile');
            const modalParam = (urlParams.get('modal') || urlParams.get('m') || '').toLowerCase();
            if (modalParam === 'consoles') {
              openConsolesModal();
            } else if (modalParam === 'top5') {
              openTop5Modal();
            } else if (modalParam === 'setup') {
              openSetupModal();
            }
          } else if (pageParam === 'stats' || pageParam === 'estatisticas') {
            setActivePage('stats');
          } else if (pageParam === 'activity' || pageParam === 'atividade') {
            setActivePage('activity');
          }

          const tabParam = (urlParams.get('tab') || urlParams.get('aba') || '').toLowerCase();
          if (tabParam === 'colecao' || tabParam === 'collection') {
            setActivePage('library');
            setHeroTab('collection');
            if (urlParams.get('roleta') === '1' || urlParams.get('roulette') === '1') {
              nextTick(() => openRouletteModal());
            } else if (urlParams.get('import') === 'steam' || urlParams.get('import') === 'gog') {
              nextTick(() => openCollectionImportModal(urlParams.get('import')));
            }
          } else if (tabParam === 'backlog') {
            setActivePage('library');
            setHeroTab('backlog');
          } else if (tabParam === 'jogando' || tabParam === 'nowplaying') {
            setActivePage('library');
            setHeroTab('nowPlaying');
          } else if (tabParam === 'zerados' || tabParam === 'finished') {
            setActivePage('library');
            setHeroTab('finished');
          }

          const retroParam = urlParams.get('retro') || urlParams.get('retrospectiva');
          if (retroParam) {
            const parsedRetroYear = parseInt(retroParam, 10);
            const parsedSlide = parseInt(urlParams.get('slide') || '0', 10);
            const showGuides = urlParams.get('guides') === '1';
            setActivePage('stats');
            nextTick(() => {
              openRetrospectivaModal(!isNaN(parsedRetroYear) ? parsedRetroYear : null);
              if (!isNaN(parsedSlide) && parsedSlide > 0) {
                goToRetroSlide(parsedSlide);
              }
              if (showGuides) retroShowSafeGuides.value = true;
            });
          }
        }

        // 5. Suporte nativo ao botão Voltar/Avançar do navegador (/@handle <-> /)
        window.addEventListener('popstate', async () => {
          const slug = extractPublicSlugFromLocation();
          if (slug) {
            await openUserProfileInApp(slug, { page: 'profile', replaceHistory: true });
          } else if (isPublicViewMode.value) {
            exitViewedProfile({ updateUrl: false });
          }
        });

        applyMobileModeClasses();
        watch([isMobileMode, mobileModePref], () => {
          applyMobileModeClasses();
          nextTick(() => refreshLucideIcons());
        });

        // Garante hidratação automática de ícones Lucide ao abrir qualquer modal ou bottom sheet
        watch([
          isBackupOpen,
          activeBackupTab,
          isDetailOpen,
          isAddEditOpen,
          isQuickFinishOpen,
          isEditProfileOpen,
          isToolsMenuOpen,
          isNowPlayingMenuOpen,
          isZeradosFilterSheetOpen,
          mobileActionGame
        ], () => {
          nextTick(() => refreshLucideIcons());
        });

        refreshLucideIcons();
        const mqMobile = window.matchMedia ? window.matchMedia('(max-width: 767px)') : null;
        const syncViewportWidth = () => {
          isNarrowScreen.value = mqMobile ? mqMobile.matches : window.innerWidth < 768;
          applyMobileModeClasses();
          if (isShareModalOpen.value) {
            nextTick(() => updateSnapshotPreviewScale());
          }
          if (isRetrospectivaOpen.value) {
            nextTick(() => updateRetroPreviewScale());
          }
        };
        window.addEventListener('resize', syncViewportWidth);
        if (mqMobile && mqMobile.addEventListener) {
          mqMobile.addEventListener('change', syncViewportWidth);
        }

        // Registro do Service Worker PWA (Cache rápido de vendors/ícones em HTTPS ou localhost)
        if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
          navigator.serviceWorker.register('./sw.js').catch(() => {});
        }

        // Global Keyboard Shortcuts (Escape, /, Ctrl+K, N)
        window.addEventListener('keydown', (e) => {
          if (e.key === 'Escape') {
            closeAllModals();
            return;
          }

          if (isRetrospectivaOpen.value) {
            if (e.key === 'ArrowRight') {
              e.preventDefault();
              nextRetroSlide();
              return;
            }
            if (e.key === 'ArrowLeft') {
              e.preventDefault();
              prevRetroSlide();
              return;
            }
          }

          const tag = document.activeElement ? document.activeElement.tagName.toLowerCase() : '';
          const isInput = tag === 'input' || tag === 'textarea' || tag === 'select' || document.activeElement?.isContentEditable;

          if ((e.key === '/' && !isInput) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
            e.preventDefault();
            if (activePage.value !== 'library') activePage.value = 'library';
            if (heroTab.value !== 'finished') heroTab.value = 'finished';
            if (!isMobileMode.value && !isZeradosControlsOpen.value) {
              isZeradosControlsOpen.value = true;
            }
            nextTick(() => {
              const searchInput = document.getElementById('zerados-search-input-mobile') || document.getElementById('zerados-search-input') || document.querySelector('input[placeholder*="Buscar"]');
              if (searchInput && searchInput.offsetParent !== null) {
                searchInput.focus();
                searchInput.select();
              } else {
                const visibleInput = Array.from(document.querySelectorAll('input[placeholder*="Buscar"]')).find(el => el.offsetParent !== null);
                if (visibleInput) {
                  visibleInput.focus();
                  visibleInput.select();
                }
              }
            });
            return;
          }

          if (e.key.toLowerCase() === 'n' && !isInput && !isAddEditOpen.value && !isQuickFinishOpen.value && !isDetailOpen.value && !isProfileOpen.value && !isPublicViewMode.value) {
            e.preventDefault();
            openContextAddGame();
          }
        });

        // Fechar dropdowns ao clicar fora
        window.addEventListener('click', (e) => {
          // Se o elemento foi desmontado ou não pertence mais ao DOM, ignore
          if (!e.target || !document.body.contains(e.target)) return;

          if (isNowPlayingLayoutMenuOpen.value) {
            const menuEl = document.querySelector('[data-nowplaying-layout-menu]');
            if (menuEl && !menuEl.contains(e.target)) {
              isNowPlayingLayoutMenuOpen.value = false;
            }
          }
          if (isNowPlayingMenuOpen.value) {
            const npMenuEl = document.querySelector('[data-nowplaying-options-menu]');
            const npMobileSheet = document.querySelector('[data-mobile-nowplaying-sheet]');
            if ((!npMenuEl || !npMenuEl.contains(e.target)) && (!npMobileSheet || !npMobileSheet.contains(e.target))) {
              isNowPlayingMenuOpen.value = false;
            }
          }
          if (isToolsMenuOpen.value) {
            const toolsMenuEl = document.querySelector('[data-tools-menu-container]');
            const mobileToolsBtn = document.querySelector('[data-mobile-tools-btn]');
            const mobileToolsSheet = document.querySelector('[data-mobile-tools-sheet]');
            if (
              (!toolsMenuEl || !toolsMenuEl.contains(e.target)) &&
              (!mobileToolsBtn || !mobileToolsBtn.contains(e.target)) &&
              (!mobileToolsSheet || !mobileToolsSheet.contains(e.target))
            ) {
              isToolsMenuOpen.value = false;
            }
          }
          if (isBacklogLayoutMenuOpen.value) {
            const bMenuEl = document.querySelector('[data-backlog-layout-menu]');
            if (bMenuEl && !bMenuEl.contains(e.target)) {
              isBacklogLayoutMenuOpen.value = false;
            }
          }
        });

        // Garante que o ano vigente ou o ano mais recente esteja selecionado por padrão
        const savedTab = localStorage.getItem('nota11_selected_year_tab');
        if (!savedTab || savedTab === 'ALL') {
          const currentCalYear = new Date().getFullYear();
          if (availableYears.value.includes(currentCalYear)) {
            selectedYearTab.value = currentCalYear;
          } else if (availableYears.value.length > 0) {
            selectedYearTab.value = availableYears.value[0];
          } else {
            selectedYearTab.value = currentCalYear;
          }
        }

        nextTick(() => {
          refreshLucideIcons();
          setTimeout(refreshLucideIcons, 100);
        });

        setTimeout(() => {
          isAppInitializing = false;
        }, 500);
      });

      // Salva automaticamente sempre que a lista de jogos mudar e recalcula armazenamento
      watch(games, (newGames) => {
        if (isAppInitializing || isApplyingCloudSync) return;
        if (!isPublicViewMode.value && StorageService) {
          StorageService.saveGames(newGames);
        }
        refreshStorageInfo();
      }, { deep: true });

      // Recalcula armazenamento se o perfil mudar
      watch(userProfile, () => {
        if (isAppInitializing || isApplyingCloudSync) return;
        if (!isPublicViewMode.value) {
          refreshStorageInfo();
        }
      }, { deep: true });

      // Salva rascunho do formulário de novo jogo em tempo real
      watch(gameForm, (newVal) => {
        if (!isEditMode.value && isAddEditOpen.value && StorageService) {
          const hasContent = Boolean(
            (newVal.title && newVal.title.trim()) ||
            (newVal.genre && newVal.genre.trim()) ||
            (newVal.coverUrl && newVal.coverUrl.trim()) ||
            (newVal.playtime && newVal.playtime !== '00:00:00' && newVal.playtime !== '0h' && newVal.playtime !== '0') ||
            newVal.isReplay ||
            newVal.isEarlyAccess ||
            newVal.isRecomp ||
            newVal.isReleaseDateOnly ||
            newVal.isPlatinum
          );
          if (hasContent) {
            StorageService.saveAddGameDraft(newVal);
            hasSavedDraft.value = true;
          }
        }
      }, { deep: true });

      // Atualiza ícones quando a página, visão, filtros ou layout mudarem
      watch([activePage, currentView, selectedYearTab, onlyReplayFilter, onlyPlatinumFilter, onlyHandheldFilter, onlyEarlyAccessFilter, onlyRecompFilter, onlyDuplicatesFilter, nowPlayingLayout, backlogLayout, nowPlayingViewMode, heroTab, currentLayout, isBatchEditMode], () => {
        refreshLucideIcons();
      });

      // Persiste preferência de ocultar capas na tabela
      watch(hideTableCovers, (newVal) => {
        if (settings.value) {
          settings.value.hideTableCovers = newVal;
          if (StorageService) {
            StorageService.saveSettings(settings.value);
          }
        }
        refreshLucideIcons();
      });

      // =======================================================================
      // COMPUTED PROPERTIES: FILTRAGEM, LISTAS & ESTATÍSTICAS
      // =======================================================================
      const nowPlayingGames = computed(() => {
        return games.value.filter(g => {
          const s = (g.status || '').toString().trim().toLowerCase();
          if (s === 'backlog' || s === 'fila' || s === 'quero jogar') return false;
          return g.status === 'Jogando' || s === 'jogando' || ((g.status === 'Zerado' || s === 'zerado') && Boolean(g.isNowPlaying));
        });
      });

      const playingShelves = computed(() => {
        if (!playingCategories.value || playingCategories.value.length === 0) {
          return [];
        }

        const categoryMap = new Map();
        playingCategories.value.forEach(cat => {
          categoryMap.set(cat.id, {
            id: cat.id,
            name: cat.name,
            icon: cat.icon || 'folder',
            games: []
          });
        });

        const uncategorizedGames = [];

        nowPlayingGames.value.forEach(game => {
          if (game.playingCategory && categoryMap.has(game.playingCategory)) {
            categoryMap.get(game.playingCategory).games.push(game);
          } else {
            const matchingCat = playingCategories.value.find(c => c.name.toLowerCase() === (game.playingCategory || '').toLowerCase());
            if (matchingCat && categoryMap.has(matchingCat.id)) {
              categoryMap.get(matchingCat.id).games.push(game);
            } else {
              uncategorizedGames.push(game);
            }
          }
        });

        const shelves = Array.from(categoryMap.values());

        if (uncategorizedGames.length > 0) {
          shelves.push({
            id: 'uncategorized',
            name: 'Outros / Sem Categoria',
            icon: 'layers',
            isDefault: true,
            games: uncategorizedGames
          });
        }

        return shelves;
      });

      const finishedGames = computed(() => {
        return games.value.filter(g => {
          const s = (g.status || '').toString().trim().toLowerCase();
          if (s === 'backlog' || s === 'fila' || s === 'quero jogar') return false;
          if (s === 'jogando') return false;
          return g.status === 'Zerado' || s === 'zerado' || s === 'finalizado' || s === 'concluido' || s === 'concluído' || s === 'completed' || s === 'finished';
        });
      });

      const backlogGames = computed(() => {
        return games.value.filter(g => {
          const s = (g.status || '').toString().trim().toLowerCase();
          return s === 'backlog' || s === 'fila' || s === 'quero jogar' || g.status === 'Backlog';
        });
      });

      const backlogEligibleGames = computed(() => {
        return window.HltbService ? window.HltbService.getBacklogEligibleGames(backlogGames.value) : backlogGames.value.filter(g => !g.playtimeHours || g.playtimeHours === 0);
      });

      const availablePlatforms = computed(() => {
        const set = new Set();
        games.value.forEach(g => {
          if (g.platform) set.add(g.platform);
        });
        return Array.from(set).sort();
      });

      const availableGenres = computed(() => {
        const map = {};
        games.value.forEach(g => {
          const list = StorageService ? StorageService.parseGenres(g.genre) : (g.genre ? [g.genre] : []);
          list.forEach(gn => {
            if (!gn) return;
            const norm = gn.trim();
            if (!norm) return;
            map[norm] = (map[norm] || 0) + 1;
          });
        });
        return Object.keys(map)
          .map(name => ({ name, count: map[name] }))
          .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));
      });

      const availableYears = computed(() => {
        const set = new Set();
        finishedGames.value.forEach(g => {
          if (g.completionYear) {
            set.add(Number(g.completionYear));
          } else if (g.completionDate) {
            const y = StorageService.extractCompletionYear(g.completionDate);
            if (y) set.add(y);
          }
        });
        return Array.from(set).sort((a, b) => b - a);
      });

      const completionConditions = [
        'Platinado/Perfeitos',
        'Condição Padrão',
        'Condição Reduzida',
        'Jogo sem fim'
      ];

      // =======================================================================
      // IDENTIFICAÇÃO DE JOGOS DUPLICADOS / REJOGADOS (DUPLICATE & REPLAY DETECTION)
      // =======================================================================
      const getGameDuplicateKey = (game) => {
        if (!game || !game.title) return '';
        const cleanTitle = (game.title || '').trim().toLowerCase();
        const cleanPlatform = (game.platform || '').trim().toLowerCase();
        const cleanStatus = (game.status || 'Zerado').trim().toLowerCase();
        const cleanPlaytime = String(game.playtime || game.playtimeHours || 0).trim();
        const cleanDate = (game.completionDate || '').trim();
        return `${cleanTitle}|${cleanPlatform}|${cleanStatus}|${cleanPlaytime}|${cleanDate}`;
      };

      const duplicateGameIds = computed(() => {
        const keyMap = new Map();
        const dupIds = new Set();
        
        for (const g of games.value) {
          const key = getGameDuplicateKey(g);
          if (!key) continue;
          if (!keyMap.has(key)) {
            keyMap.set(key, []);
          }
          keyMap.get(key).push(g.id);
        }

        for (const [key, ids] of keyMap.entries()) {
          if (ids.length > 1) {
            for (const id of ids) {
              dupIds.add(id);
            }
          }
        }

        return dupIds;
      });

      const isGameDuplicate = (game) => {
        if (!game || !game.id) return false;
        return duplicateGameIds.value.has(game.id);
      };

      // Precomputação O(N) de Replays com Set para consultas O(1) ultra-rápidas no template
      const replayGameIds = computed(() => {
        const repIds = new Set();
        const gamesByTitle = new Map();

        const allGames = games.value || [];
        for (let i = 0; i < allGames.length; i++) {
          const g = allGames[i];
          if (!g || !g.title) continue;
          if (g.isReplay) {
            repIds.add(g.id);
            continue;
          }
          const clean = g.title.trim().toLowerCase();
          let group = gamesByTitle.get(clean);
          if (!group) {
            group = [];
            gamesByTitle.set(clean, group);
          }
          group.push(g);
        }

        for (const list of gamesByTitle.values()) {
          if (list.length <= 1) continue;

          // Se tem 'Jogando' e múltiplos registros do mesmo jogo, o 'Jogando' é Replay
          for (let i = 0; i < list.length; i++) {
            const g = list[i];
            if (g.status === 'Jogando') {
              repIds.add(g.id);
            }
          }

          // Para os Zerados, o registro mais antigo é o original; os posteriores são Replay
          const finishedList = list.filter(g => g.status === 'Zerado');
          if (finishedList.length > 1) {
            finishedList.sort((a, b) => {
              const parseDate = (g) => {
                if (g.completionDate) {
                  const t = new Date(g.completionDate).getTime();
                  if (!isNaN(t) && t > 0) return t;
                }
                if (g.completionYear) {
                  const y = Number(g.completionYear);
                  if (!isNaN(y) && y > 0) return new Date(y, 0, 1).getTime();
                }
                if (g.createdAt) {
                  const t = new Date(g.createdAt).getTime();
                  if (!isNaN(t) && t > 0) return t;
                }
                return 0;
              };
              return parseDate(a) - parseDate(b);
            });
            for (let i = 1; i < finishedList.length; i++) {
              repIds.add(finishedList[i].id);
            }
          }
        }

        return repIds;
      });

      const isGameReplay = (game) => {
        if (!game || !game.id) return false;
        return replayGameIds.value.has(game.id);
      };

      const getReplayLabel = (game) => {
        if (!isGameReplay(game)) return null;
        return game.status === 'Jogando' ? 'Rejogando' : 'Rejogado';
      };

      const filteredFinishedGames = computed(() => {
        let list = [...finishedGames.value];

        // 1. Busca por Texto (Título, Plataforma, Gênero, Ano, Condição)
        if (searchQuery.value.trim()) {
          const q = searchQuery.value.toLowerCase().trim();
          list = list.filter(g => {
            const listGenres = StorageService ? StorageService.parseGenres(g.genre) : [];
            const genreMatch = (g.genre && g.genre.toLowerCase().includes(q)) || listGenres.some(gn => gn.toLowerCase().includes(q));
            return (
              (g.title && g.title.toLowerCase().includes(q)) ||
              (g.platform && g.platform.toLowerCase().includes(q)) ||
              genreMatch ||
              (g.completionYear && String(g.completionYear).includes(q)) ||
              (g.completionCondition && g.completionCondition.toLowerCase().includes(q))
            );
          });
        }

        // 2. Filtro de Plataforma
        if (platformFilter.value !== 'ALL') {
          list = list.filter(g => g.platform === platformFilter.value);
        }

        // 3. Filtro de Gênero Individual
        if (genreFilter.value !== 'ALL') {
          list = list.filter(g => {
            const listGenres = StorageService ? StorageService.parseGenres(g.genre) : (g.genre ? [g.genre] : []);
            return listGenres.some(gn => gn.toLowerCase() === genreFilter.value.toLowerCase());
          });
        }

        // 4. Filtro de Condição de Zerar
        if (conditionFilter.value !== 'ALL') {
          list = list.filter(g => g.completionCondition === conditionFilter.value);
        }

        // 5. Filtro de Ano
        if (yearFilter.value !== 'ALL') {
          list = list.filter(g => String(g.completionYear) === String(yearFilter.value));
        }

        // 6. Filtro de Nota (1 a 11)
        if (ratingFilter.value !== 'ALL') {
          if (ratingFilter.value === '11') {
            list = list.filter(g => g.rating === 11);
          } else if (ratingFilter.value === '9-10') {
            list = list.filter(g => g.rating >= 9 && g.rating <= 10);
          } else if (ratingFilter.value === '7-8') {
            list = list.filter(g => g.rating >= 7 && g.rating <= 8);
          } else if (ratingFilter.value === '1-6') {
            list = list.filter(g => g.rating >= 1 && g.rating <= 6);
          } else if (ratingFilter.value === '10') {
            list = list.filter(g => g.rating === 10);
          }
        }

        // 7. Filtro de Dispositivo Portátil (Steam Deck / PC)
        if (onlyHandheldFilter.value) {
          list = list.filter(g => isGameHandheld(g));
        }

        // 8. Filtro de Jogos Platinados
        if (onlyPlatinumFilter.value) {
          list = list.filter(g => g.completionCondition === 'Platinado/Perfeitos' || g.isPlatinum);
        }

        // 9. Filtro de Jogos Rejogados (Duplicados na lista)
        if (onlyReplayFilter.value) {
          list = list.filter(g => isGameReplay(g));
        }

        // 10. Filtro de Jogos em Early Access (Acesso Antecipado)
        if (onlyEarlyAccessFilter.value) {
          list = list.filter(g => g.isEarlyAccess);
        }

        // 11. Filtro de Jogos Recomp / Decomp
        if (onlyRecompFilter.value) {
          list = list.filter(g => g.isRecomp);
        }

        // 12. Filtro de Possíveis Duplicados (Mesmos dados)
        if (onlyDuplicatesFilter.value) {
          list = list.filter(g => isGameDuplicate(g));
        }

        // 11. Ordenação
        list.sort((a, b) => {
          if (sortBy.value === 'custom') {
            return 0; // Ordem personalizada manual
          }
          const parseDate = (g) => {
            if (g.completionDate) {
              const t = new Date(g.completionDate).getTime();
              if (!isNaN(t) && t > 0) return t;
            }
            if (g.completionYear) {
              const y = Number(g.completionYear);
              if (!isNaN(y) && y > 0) return new Date(y, 0, 1).getTime();
            }
            if (g.createdAt) {
              const t = new Date(g.createdAt).getTime();
              if (!isNaN(t) && t > 0) return t;
            }
            return 0;
          };
          if (sortBy.value === 'date-desc') {
            return parseDate(b) - parseDate(a);
          }
          if (sortBy.value === 'date-asc') {
            return parseDate(a) - parseDate(b);
          }
          if (sortBy.value === 'year-desc') {
            return (b.completionYear || 0) - (a.completionYear || 0);
          }
          if (sortBy.value === 'year-asc') {
            return (a.completionYear || 0) - (b.completionYear || 0);
          }
          if (sortBy.value === 'rating-desc') {
            return (b.rating || 0) - (a.rating || 0);
          }
          if (sortBy.value === 'rating-asc') {
            return (a.rating || 0) - (b.rating || 0);
          }
          if (sortBy.value === 'title-asc') {
            return (a.title || '').localeCompare(b.title || '');
          }
          if (sortBy.value === 'title-desc') {
            return (b.title || '').localeCompare(a.title || '');
          }
          if (sortBy.value === 'platform-asc') {
            return (a.platform || '').localeCompare(b.platform || '');
          }
          if (sortBy.value === 'platform-desc') {
            return (b.platform || '').localeCompare(a.platform || '');
          }
          if (sortBy.value === 'genre-asc') {
            return (a.genre || '').localeCompare(b.genre || '');
          }
          if (sortBy.value === 'genre-desc') {
            return (b.genre || '').localeCompare(a.genre || '');
          }
          if (sortBy.value === 'time-desc') {
            return (b.playtimeHours || 0) - (a.playtimeHours || 0);
          }
          if (sortBy.value === 'time-asc') {
            return (a.playtimeHours || 0) - (b.playtimeHours || 0);
          }
          if (sortBy.value === 'condition-asc') {
            return (a.completionCondition || '').localeCompare(b.completionCondition || '');
          }
          if (sortBy.value === 'condition-desc') {
            return (b.completionCondition || '').localeCompare(a.completionCondition || '');
          }
          return 0;
        });

        return list;
      });

      const isMasterpieceExpanded = ref(false);

      const masterpieceGames = computed(() => {
        const list = games.value.filter(g => {
          const s = (g.status || '').toString().trim().toLowerCase();
          const isZerado = g.status === 'Zerado' || s === 'zerado' || s === 'finalizado' || s === 'concluido' || s === 'concluído' || s === 'completed' || s === 'finished';
          return isZerado && Number(g.rating) === 11;
        });

        // Ordenar os Nota 11 do mais recente para o mais antigo (últimos zerados primeiro)
        return list.slice().sort((a, b) => {
          const parseTime = (game) => {
            if (game.completionDate) {
              const t = new Date(game.completionDate).getTime();
              if (!isNaN(t) && t > 0) return t;
            }
            if (game.completionYear) {
              const y = Number(game.completionYear);
              if (!isNaN(y) && y > 0) return new Date(y, 11, 31).getTime();
            }
            if (game.createdAt) {
              const t = new Date(game.createdAt).getTime();
              if (!isNaN(t) && t > 0) return t;
            }
            return 0;
          };

          const timeA = parseTime(a);
          const timeB = parseTime(b);
          if (timeB !== timeA) return timeB - timeA;
          return 0;
        });
      });

      const displayedMasterpieceGames = computed(() => {
        if (isMasterpieceExpanded.value) {
          return masterpieceGames.value;
        }
        return masterpieceGames.value.slice(0, 5);
      });

      const toggleMasterpieceExpanded = () => {
        isMasterpieceExpanded.value = !isMasterpieceExpanded.value;
      };

      const backlogStats = computed(() => {
        const bgList = backlogGames.value || [];
        const total = bgList.length;
        let totalHoursNumber = 0;
        let estimatedCount = 0;
        let highPriorityCount = 0;
        let medPriorityCount = 0;
        let lowPriorityCount = 0;

        bgList.forEach(g => {
          const h = Number(g.playtimeHours) || 0;
          if (h > 0) {
            totalHoursNumber += h;
            estimatedCount++;
          }
          const p = (g.priority || '').toLowerCase();
          if (p === 'alta' || p === 'high' || p === '1' || p === 'p1') highPriorityCount++;
          else if (p === 'média' || p === 'media' || p === 'medium' || p === '2' || p === 'p2') medPriorityCount++;
          else if (p === 'baixa' || p === 'low' || p === '3' || p === 'p3') lowPriorityCount++;
        });

        const avgHours = estimatedCount > 0 ? (totalHoursNumber / estimatedCount).toFixed(1) : '0.0';
        const totMin = Math.round(totalHoursNumber * 60);
        const dispH = Math.floor(totMin / 60);
        const dispM = totMin % 60;
        const totalPlaytimeFormatted = dispM > 0 ? `${dispH}h ${dispM}m` : `${dispH}h`;
        const totalDays = (totalHoursNumber / 24).toFixed(1);

        // Previsão de ritmo baseada nos jogos zerados
        const finishedList = finishedGames.value || [];
        const finishedTotalHours = finishedList.reduce((acc, g) => acc + (Number(g.playtimeHours) || 0), 0);
        const yearsCount = Math.max(1, availableYears.value ? availableYears.value.length : 1);
        const avgHoursPerYear = finishedTotalHours > 0 ? (finishedTotalHours / yearsCount) : 0;
        const avgHoursPerMonth = avgHoursPerYear > 0 ? (avgHoursPerYear / 12) : 0;
        let estimatedMonthsToClear = null;
        if (avgHoursPerMonth > 0 && totalHoursNumber > 0) {
          estimatedMonthsToClear = Math.max(0.1, (totalHoursNumber / avgHoursPerMonth)).toFixed(1);
        }

        return {
          totalGames: total,
          totalHours: Math.round(totalHoursNumber),
          totalHoursDecimal: Number(totalHoursNumber.toFixed(1)),
          totalPlaytimeFormatted,
          totalDays,
          avgHours,
          estimatedCount,
          unestimatedCount: Math.max(0, total - estimatedCount),
          highPriorityCount,
          medPriorityCount,
          lowPriorityCount,
          estimatedMonthsToClear,
          avgHoursPerMonth: avgHoursPerMonth > 0 ? avgHoursPerMonth.toFixed(1) : null
        };
      });

      const stats = computed(() => {
        const finished = finishedGames.value || [];
        const total = finished.length;
        
        let totalHoursNumber = 0;
        let totalRatingSum = 0;
        let ratedCount = 0;
        let count11 = 0;
        let countHandheld = 0;
        let countEarlyAccess = 0;
        let countRecomp = 0;
        let countPlatinum = 0;
        let countStandard = 0;
        let countReduced = 0;
        let countEndless = 0;

        finished.forEach(g => {
          totalHoursNumber += (g.playtimeHours || 0);
          if (g.rating !== undefined && g.rating !== null && g.rating !== '') {
            const numR = Number(g.rating);
            if (!isNaN(numR) && numR >= 1 && numR <= 11) {
              totalRatingSum += numR;
              ratedCount++;
              if (numR === 11) count11++;
            }
          }
          if (isGameHandheld(g)) countHandheld++;
          if (g.isEarlyAccess) countEarlyAccess++;
          if (g.isRecomp) countRecomp++;
          
          let cond = 'Condição Padrão';
          if (Boolean(g.isPlatinum) || g.completionCondition === 'Platinado/Perfeitos') {
            cond = 'Platinado/Perfeitos';
          } else if (StorageService && StorageService.normalizeCompletionCondition) {
            cond = StorageService.normalizeCompletionCondition(g.completionCondition, Boolean(g.isPlatinum));
          } else {
            const raw = (g.completionCondition || '').toLowerCase().trim();
            if (raw.includes('platina') || raw.includes('100%') || raw.includes('perfeit')) {
              cond = 'Platinado/Perfeitos';
            } else if (raw.includes('reduz') || raw.includes('any%') || raw.includes('curt') || raw.includes('rush') || raw.includes('principal') || raw.includes('rapida') || raw.includes('rápida') || raw.includes('historia') || raw.includes('história')) {
              cond = 'Condição Reduzida';
            } else if (raw.includes('sem fim') || raw.includes('infinit') || raw.includes('mmo') || raw.includes('multi') || raw.includes('endless')) {
              cond = 'Jogo sem fim';
            }
          }

          if (cond === 'Platinado/Perfeitos') {
            countPlatinum++;
          } else if (cond === 'Condição Reduzida') {
            countReduced++;
          } else if (cond === 'Jogo sem fim') {
            countEndless++;
          } else {
            countStandard++;
          }
        });

        const avgRating = ratedCount > 0 ? (totalRatingSum / ratedCount).toFixed(1) : '0.0';
        
        const totMin = Math.round(totalHoursNumber * 60);
        const dispH = Math.floor(totMin / 60);
        const dispM = totMin % 60;
        const totalPlaytimeFormatted = dispM > 0 ? `${dispH}h ${dispM}m` : `${dispH}h`;

        const countReplay = finished.filter(g => isGameReplay(g)).length;
        const bStats = backlogStats.value || {};

        return {
          totalFinished: total,
          totalPlaying: nowPlayingGames.value ? nowPlayingGames.value.length : 0,
          nowPlayingCount: nowPlayingGames.value ? nowPlayingGames.value.length : 0,
          totalBacklog: backlogGames.value ? backlogGames.value.length : 0,
          backlogTotalHours: bStats.totalHours || 0,
          backlogTotalPlaytimeFormatted: bStats.totalPlaytimeFormatted || '0h',
          totalPlaytimeHours: Math.round(totalHoursNumber),
          totalPlaytimeFormatted,
          averageRating: avgRating,
          ratedCount,
          masterpiecesCount: count11,
          handheldCount: countHandheld,
          earlyAccessCount: countEarlyAccess,
          recompCount: countRecomp,
          platinumCount: countPlatinum,
          standardCount: countStandard,
          reducedCount: countReduced,
          endlessCount: countEndless,
          replayCount: countReplay
        };
      });

      // =======================================================================
      // COMPUTED PROPERTIES: VISÃO POR ANO & ANÁLISE ANUAL
      // =======================================================================
      const yearlyStatsList = computed(() => {
        const finished = filteredFinishedGames.value;
        const years = availableYears.value;

        return years.map(year => {
          const yearGames = finished.filter(g => {
            const y = g.completionYear || (g.completionDate ? StorageService.extractCompletionYear(g.completionDate) : null);
            return Number(y) === Number(year);
          });

          let totalHours = 0;
          let totalRatingSum = 0;
          let ratedCount = 0;
          let count11 = 0;
          let countHandheld = 0;
          let countEarlyAccess = 0;
          let countRecomp = 0;
          let countPlatinum = 0;
          let countReplay = 0;

          yearGames.forEach(g => {
            totalHours += (g.playtimeHours || 0);
            if (g.rating !== undefined && g.rating !== null) {
              totalRatingSum += g.rating;
              ratedCount++;
              if (g.rating === 11) count11++;
            }
            if (isGameHandheld(g)) countHandheld++;
            if (g.isEarlyAccess) countEarlyAccess++;
            if (g.isRecomp) countRecomp++;
            if (g.completionCondition === 'Platinado/Perfeitos' || g.isPlatinum) countPlatinum++;
            if (isGameReplay(g)) countReplay++;
          });

          const avgRating = ratedCount > 0 ? (totalRatingSum / ratedCount).toFixed(1) : '0.0';
          const totMin = Math.round(totalHours * 60);
          const dispH = Math.floor(totMin / 60);
          const dispM = totMin % 60;
          const totalPlaytimeFormatted = dispM > 0 ? `${dispH}h ${dispM}m` : `${dispH}h`;

          return {
            year,
            totalGames: yearGames.length,
            totalPlaytimeHours: Math.round(totalHours),
            totalPlaytimeFormatted,
            averageRating: avgRating,
            masterpiecesCount: count11,
            handheldCount: countHandheld,
            earlyAccessCount: countEarlyAccess,
            recompCount: countRecomp,
            platinumCount: countPlatinum,
            replayCount: countReplay,
            games: yearGames
          };
        });
      });

      const selectedYearStats = computed(() => {
        if (selectedYearTab.value === 'ALL') {
          return {
            title: 'Todos os Anos',
            isAll: true,
            totalGames: finishedGames.value.length,
            totalPlaytimeFormatted: stats.value.totalPlaytimeFormatted,
            totalPlaytimeHours: stats.value.totalPlaytimeHours,
            averageRating: stats.value.averageRating,
            masterpiecesCount: stats.value.masterpiecesCount,
            platinumCount: stats.value.platinumCount,
            handheldCount: stats.value.handheldCount,
            earlyAccessCount: stats.value.earlyAccessCount,
            replayCount: stats.value.replayCount
          };
        }
        const found = yearlyStatsList.value.find(item => Number(item.year) === Number(selectedYearTab.value));
        if (found) {
          return {
            title: `Ano ${found.year}`,
            year: found.year,
            isAll: false,
            totalGames: found.totalGames,
            totalPlaytimeFormatted: found.totalPlaytimeFormatted,
            totalPlaytimeHours: found.totalPlaytimeHours,
            averageRating: found.averageRating,
            masterpiecesCount: found.masterpiecesCount,
            platinumCount: found.platinumCount,
            handheldCount: found.handheldCount,
            earlyAccessCount: found.earlyAccessCount,
            replayCount: found.replayCount
          };
        }
        return {
          title: `Ano ${selectedYearTab.value}`,
          year: selectedYearTab.value,
          isAll: false,
          totalGames: 0,
          totalPlaytimeFormatted: '0h',
          totalPlaytimeHours: 0,
          averageRating: '0.0',
          masterpiecesCount: 0,
          platinumCount: 0,
          handheldCount: 0,
          earlyAccessCount: 0,
          replayCount: 0
        };
      });

      const selectedYearGames = computed(() => {
        if (selectedYearTab.value === 'ALL') {
          return filteredFinishedGames.value;
        }
        return filteredFinishedGames.value.filter(g => {
          const y = g.completionYear || (g.completionDate ? StorageService.extractCompletionYear(g.completionDate) : null);
          return Number(y) === Number(selectedYearTab.value);
        });
      });

      // Fallback automático: se o ano selecionado não possui jogos zerados mas existem jogos em outros anos, mostra 'Todos os Anos'
      watch(yearlyStatsList, (list) => {
        if (!list || list.length === 0) return;
        if (selectedYearTab.value !== 'ALL') {
          const hasSelectedYear = list.some(item => Number(item.year) === Number(selectedYearTab.value));
          if (!hasSelectedYear) {
            selectedYearTab.value = 'ALL';
            try { localStorage.setItem('nota11_selected_year_tab', 'ALL'); } catch (e) {}
          }
        }
      }, { immediate: true });

      // =======================================================================
      // COMPUTED PROPERTIES: SNAPSHOTS PARA COMPARTILHAMENTO EM IMAGEM (.PNG)
      // =======================================================================
      const shareAvailableYears = computed(() => {
        const set = new Set(availableYears.value);
        set.add(currentCalendarYear);
        return Array.from(set).sort((a, b) => b - a);
      });

      const getYearGameCount = (year) => {
        if (year === 'ALL') return finishedGames.value.length;
        const finished = finishedGames.value || [];
        return finished.filter(g => {
          const info = getGameCompletionDateInfo(g);
          return Number(info.year) === Number(year);
        }).length;
      };

      const shareAvailableMonths = computed(() => {
        const finished = finishedGames.value || [];
        const year = shareSelectedYear.value;
        const monthCounts = {};
        for (let m = 1; m <= 12; m++) monthCounts[m] = 0;

        finished.forEach(g => {
          const info = getGameCompletionDateInfo(g);
          if (year === 'ALL' || Number(info.year) === Number(year)) {
            if (info.month && monthCounts[info.month] !== undefined) {
              monthCounts[info.month]++;
            }
          }
        });

        return MONTH_NAMES.map(m => ({
          ...m,
          count: monthCounts[m.value] || 0
        }));
      });

      const isShareCurrentMonthActive = computed(() => {
        return shareSnapshotType.value === 'year' &&
               Number(shareSelectedYear.value) === currentCalendarYear &&
               Number(shareSelectedMonth.value) === currentCalendarMonth;
      });

      const isSharePreviousMonthActive = computed(() => {
        const prevMonth = currentCalendarMonth === 1 ? 12 : currentCalendarMonth - 1;
        const prevYear = currentCalendarMonth === 1 ? currentCalendarYear - 1 : currentCalendarYear;
        return shareSnapshotType.value === 'year' &&
               Number(shareSelectedYear.value) === prevYear &&
               Number(shareSelectedMonth.value) === prevMonth;
      });

      const setShareCurrentMonth = () => {
        shareSnapshotType.value = 'year';
        shareSelectedYear.value = currentCalendarYear;
        shareSelectedMonth.value = currentCalendarMonth;
        nextTick(() => refreshLucideIcons());
      };

      const setSharePreviousMonth = () => {
        shareSnapshotType.value = 'year';
        if (currentCalendarMonth === 1) {
          shareSelectedYear.value = currentCalendarYear - 1;
          shareSelectedMonth.value = 12;
        } else {
          shareSelectedYear.value = currentCalendarYear;
          shareSelectedMonth.value = currentCalendarMonth - 1;
        }
        nextTick(() => refreshLucideIcons());
      };

      const setShareFullYear = () => {
        shareSnapshotType.value = 'year';
        shareSelectedMonth.value = 'ALL';
        nextTick(() => refreshLucideIcons());
      };

      const shareGamesList = computed(() => {
        if (shareSnapshotType.value === 'nowPlaying') {
          return nowPlayingGames.value;
        }
        const finished = finishedGames.value || [];
        return finished.filter(g => {
          const info = getGameCompletionDateInfo(g);

          // Filtro por ano
          if (shareSelectedYear.value !== 'ALL') {
            if (Number(info.year) !== Number(shareSelectedYear.value)) {
              return false;
            }
          }

          // Filtro por mês (quando não for 'ALL')
          if (shareSelectedMonth.value && shareSelectedMonth.value !== 'ALL') {
            if (Number(info.month) !== Number(shareSelectedMonth.value)) {
              return false;
            }
          }

          return true;
        });
      });

      const shareYearStats = computed(() => {
        const list = shareGamesList.value;
        let totalHours = 0;
        let totalRatingSum = 0;
        let ratedCount = 0;
        let count11 = 0;
        let countHandheld = 0;
        let countPlatinum = 0;

        list.forEach(g => {
          totalHours += (g.playtimeHours || 0);
          if (g.rating !== undefined && g.rating !== null) {
            totalRatingSum += g.rating;
            ratedCount++;
            if (g.rating === 11) count11++;
          }
          if (isGameHandheld(g)) countHandheld++;
          if (g.completionCondition === 'Platinado/Perfeitos' || g.isPlatinum) countPlatinum++;
        });

        const avgRating = ratedCount > 0 ? (totalRatingSum / ratedCount).toFixed(1) : '0.0';
        const totMin = Math.round(totalHours * 60);
        const dispH = Math.floor(totMin / 60);
        const dispM = totMin % 60;
        const totalPlaytimeFormatted = dispM > 0 ? `${dispH}h ${dispM}m` : `${dispH}h`;

        return {
          totalGames: list.length,
          totalPlaytimeFormatted,
          totalPlaytimeHours: Math.round(totalHours),
          averageRating: avgRating,
          masterpiecesCount: count11,
          platinumCount: countPlatinum,
          handheldCount: countHandheld
        };
      });

      const getRatingVerdictLabel = (rating) => {
        if (rating === null || rating === undefined || rating === '') return 'Sem Nota';
        const r = Math.round(Number(rating));
        if (r === 11) return 'Obra-Prima Nota 11';
        if (r === 10) return 'Excepcional';
        if (r === 9) return 'Incrível';
        if (r === 8) return 'Muito Bom';
        if (r === 7) return 'Bom';
        if (r === 6) return 'Legal';
        if (r === 5) return 'Mediano';
        if (r === 4) return 'Abaixo da Média';
        if (r === 3) return 'Fraco';
        if (r === 2) return 'Ruim';
        return 'Terrível';
      };

      const shareFinishedGamesOptions = computed(() => {
        const list = [...(finishedGames.value || [])];
        return list.sort((a, b) => {
          const dateA = a.completionDate ? new Date(a.completionDate).getTime() : (a.completionYear ? new Date(`${a.completionYear}-12-31`).getTime() : 0);
          const dateB = b.completionDate ? new Date(b.completionDate).getTime() : (b.completionYear ? new Date(`${b.completionYear}-12-31`).getTime() : 0);
          if (dateB !== dateA) return dateB - dateA;
          const updA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
          const updB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
          return updB - updA;
        });
      });

      const shareSelectedGame = computed(() => {
        const list = shareFinishedGamesOptions.value;
        if (!list || list.length === 0) return null;
        if (shareSelectedGameId.value) {
          const found = list.find(g => g.id === shareSelectedGameId.value);
          if (found) return found;
        }
        return list[0];
      });

      const shareGameStats = computed(() => {
        const game = shareSelectedGame.value;
        if (!game) return null;

        const allFinished = finishedGames.value || [];
        const totalFinished = allFinished.length;
        const dateInfo = getGameCompletionDateInfo(game);
        const year = dateInfo && dateInfo.year ? Number(dateInfo.year) : null;

        // Data de conclusão formatada
        let completionDateDisplay = 'Não informada';
        let completionDateSub = 'Data de Conclusão';
        if (isGameReleaseDateOnly(game)) {
          completionDateDisplay = game.completionYear ? String(game.completionYear) : '-';
          completionDateSub = 'Ano de Lançamento';
        } else if (isGameYearOnly(game)) {
          completionDateDisplay = String(game.completionYear || year || '-');
          completionDateSub = 'Ano da Conclusão';
        } else if (game.completionDate) {
          completionDateDisplay = formatDate(game.completionDate);
          completionDateSub = 'Data de Conclusão';
        } else if (year) {
          completionDateDisplay = String(year);
          completionDateSub = 'Ano da Conclusão';
        }

        // Posição no ano (ex: 4º zerado em 2026)
        let yearTotal = 0;
        let yearRank = null;
        if (year) {
          const sameYear = allFinished.filter(g => {
            const info = getGameCompletionDateInfo(g);
            return info && Number(info.year) === year;
          });
          yearTotal = sameYear.length;
          // Ordena cronologicamente (do mais antigo para o mais recente) para obter o ordinal correto
          const sortedYear = [...sameYear].sort((a, b) => {
            const tA = a.completionDate ? new Date(a.completionDate).getTime() : (a.createdAt ? new Date(a.createdAt).getTime() : 0);
            const tB = b.completionDate ? new Date(b.completionDate).getTime() : (b.createdAt ? new Date(b.createdAt).getTime() : 0);
            if (tA !== tB) return tA - tB;
            return String(a.id).localeCompare(String(b.id));
          });
          const idx = sortedYear.findIndex(g => g.id === game.id);
          yearRank = idx !== -1 ? idx + 1 : yearTotal;
        }

        // Comparação de nota com média da coleção
        const avgRatingNum = parseFloat(stats.value.averageRating) || 0;
        let ratingComparisonLabel = 'Avaliação registrada';
        let ratingComparisonTone = 'neutral';
        if (game.rating === 11) {
          const mpCount = stats.value.masterpiecesCount || 1;
          ratingComparisonLabel = mpCount === 1 ? '1ª Obra-Prima da coleção' : `Hall Nota 11 (${mpCount} obras-primas)`;
          ratingComparisonTone = 'gold';
        } else if (game.rating !== null && game.rating !== undefined && avgRatingNum > 0) {
          const diff = Number(game.rating) - avgRatingNum;
          if (diff >= 0.3) {
            ratingComparisonLabel = `+${diff.toFixed(1)} acima da média (${avgRatingNum.toFixed(1)})`;
            ratingComparisonTone = 'positive';
          } else if (diff <= -0.3) {
            ratingComparisonLabel = `${diff.toFixed(1)} frente à média (${avgRatingNum.toFixed(1)})`;
            ratingComparisonTone = 'low';
          } else {
            ratingComparisonLabel = `Na média da coleção (${avgRatingNum.toFixed(1)})`;
            ratingComparisonTone = 'neutral';
          }
        }

        // Comparação de tempo de jogo
        const gameHours = Number(game.playtimeHours) || 0;
        const playtimeDisplay = hasPlaytime(game) ? formatPlaytime(game) : 'Não informado';
        const gamesWithTime = allFinished.filter(g => (Number(g.playtimeHours) || 0) > 0);
        let playtimeComparisonLabel = 'Tempo total registrado';
        if (gameHours > 0 && gamesWithTime.length > 1) {
          const sortedByTime = [...gamesWithTime].sort((a, b) => (Number(b.playtimeHours) || 0) - (Number(a.playtimeHours) || 0));
          const rank = sortedByTime.findIndex(g => g.id === game.id) + 1;
          const totalHrs = gamesWithTime.reduce((acc, g) => acc + (Number(g.playtimeHours) || 0), 0);
          const avgHrs = totalHrs / gamesWithTime.length;
          if (rank > 0 && rank <= 10) {
            playtimeComparisonLabel = `#${rank} mais longo da coleção`;
          } else if (gameHours >= avgHrs * 1.15) {
            playtimeComparisonLabel = `Acima da média (${Math.round(avgHrs)}h)`;
          } else if (gameHours <= avgHrs * 0.85) {
            playtimeComparisonLabel = `Abaixo da média (${Math.round(avgHrs)}h)`;
          } else {
            playtimeComparisonLabel = `Na média da coleção (${Math.round(avgHrs)}h)`;
          }
        } else if (gameHours === 0) {
          playtimeComparisonLabel = 'Sem horas registradas';
        }

        // Estatística da plataforma
        const platformCount = allFinished.filter(g => (g.platform || '').trim() === (game.platform || '').trim()).length;

        // Progresso da barra visual de nota (0 a 100%)
        const ratingNum = game.rating !== null && game.rating !== undefined ? Number(game.rating) : 0;
        const ratingBarPercent = ratingNum === 11 ? 100 : Math.max(0, Math.min(100, Math.round((ratingNum / 10) * 100)));

        return {
          ratingLabel: getRatingVerdictLabel(game.rating),
          ratingBarPercent,
          completionDateDisplay,
          completionDateSub,
          playtimeDisplay,
          playtimeComparisonLabel,
          year,
          yearRank,
          yearTotal,
          totalFinished,
          platformCount,
          avgLibraryRating: stats.value.averageRating,
          ratingComparisonLabel,
          ratingComparisonTone,
          genres: parseGameGenres(game)
        };
      });

      // =======================================================================
      // COMPUTED PROPERTIES: DASHBOARD DE ESTATÍSTICAS AVANÇADAS
      // =======================================================================
      const statsOverview = computed(() => {
        const s = stats.value;
        const totalDays = (s.totalPlaytimeHours / 24).toFixed(1);
        const platRate = s.totalFinished > 0 ? Math.round((s.platinumCount / s.totalFinished) * 100) : 0;
        const handheldRate = s.totalFinished > 0 ? Math.round((s.handheldCount / s.totalFinished) * 100) : 0;
        const earlyAccessRate = s.totalFinished > 0 ? Math.round((s.earlyAccessCount / s.totalFinished) * 100) : 0;
        const replayRate = s.totalFinished > 0 ? Math.round((s.replayCount / s.totalFinished) * 100) : 0;
        const masterpieceRate = s.totalFinished > 0 ? Math.round((s.masterpiecesCount / s.totalFinished) * 100) : 0;
        return {
          ...s,
          totalDays,
          platRate,
          handheldRate,
          earlyAccessRate,
          replayRate,
          masterpieceRate,
          backlogStats: backlogStats.value
        };
      });

      const platformDistribution = computed(() => {
        const finished = finishedGames.value;
        const total = finished.length || 1;
        const map = {};

        finished.forEach(g => {
          const plat = g.platform || 'Outra Plataforma';
          if (!map[plat]) {
            map[plat] = { platform: plat, count: 0, playtimeHours: 0, platinums: 0, masterpieces: 0 };
          }
          map[plat].count++;
          map[plat].playtimeHours += (g.playtimeHours || 0);
          if (g.completionCondition === 'Platinado/Perfeitos' || g.isPlatinum) map[plat].platinums++;
          if (g.rating === 11) map[plat].masterpieces++;
        });

        return Object.values(map)
          .map(item => {
            const totMin = Math.round(item.playtimeHours * 60);
            const dispH = Math.floor(totMin / 60);
            const dispM = totMin % 60;
            return {
              ...item,
              totalHoursRound: Math.round(item.playtimeHours),
              playtimeFormatted: dispM > 0 ? `${dispH}h ${dispM}m` : `${dispH}h`,
              percentage: Math.round((item.count / total) * 100)
            };
          })
          .sort((a, b) => b.count - a.count);
      });

      const genreDistribution = computed(() => {
        const finished = finishedGames.value;
        const total = finished.length || 1;
        const map = {};

        finished.forEach(g => {
          const parsed = StorageService ? StorageService.parseGenres(g.genre) : (g.genre ? [g.genre] : []);
          const genreList = parsed.length > 0 ? parsed : ['Não especificado'];
          
          genreList.forEach(genreName => {
            if (!map[genreName]) {
              map[genreName] = { genre: genreName, count: 0, playtimeHours: 0, platinums: 0, masterpieces: 0 };
            }
            map[genreName].count++;
            map[genreName].playtimeHours += (g.playtimeHours || 0);
            if (g.completionCondition === 'Platinado/Perfeitos' || g.isPlatinum) map[genreName].platinums++;
            if (g.rating === 11) map[genreName].masterpieces++;
          });
        });

        return Object.values(map)
          .map(item => {
            const totMin = Math.round(item.playtimeHours * 60);
            const dispH = Math.floor(totMin / 60);
            const dispM = totMin % 60;
            return {
              ...item,
              totalHoursRound: Math.round(item.playtimeHours),
              playtimeFormatted: dispM > 0 ? `${dispH}h ${dispM}m` : `${dispH}h`,
              percentage: Math.round((item.count / total) * 100)
            };
          })
          .sort((a, b) => b.count - a.count || b.playtimeHours - a.playtimeHours);
      });

      const ratingDistribution = computed(() => {
        const allGames = games.value || [];
        const counts = {};
        for (let i = 1; i <= 11; i++) counts[i] = 0;

        let totalRated = 0;
        allGames.forEach(g => {
          if (g.rating !== undefined && g.rating !== null && g.rating !== '') {
            const score = Math.round(Number(g.rating));
            if (score >= 1 && score <= 11) {
              counts[score]++;
              totalRated++;
            }
          }
        });

        const maxCount = Math.max(...Object.values(counts), 0);

        return Object.keys(counts).map(key => {
          const score = Number(key);
          const count = counts[score];
          return {
            rating: score,
            count,
            percentage: totalRated > 0 ? Math.round((count / totalRated) * 100) : 0,
            barHeightPercentage: maxCount > 0 && count > 0 ? Math.max(12, Math.round((count / maxCount) * 100)) : 0
          };
        });
      });

      const conditionDistribution = computed(() => {
        const finished = finishedGames.value || [];
        const total = finished.length;
        const counts = {
          'Platinado/Perfeitos': 0,
          'Condição Padrão': 0,
          'Condição Reduzida': 0,
          'Jogo sem fim': 0
        };

        finished.forEach(g => {
          let cond = 'Condição Padrão';
          if (Boolean(g.isPlatinum) || g.completionCondition === 'Platinado/Perfeitos') {
            cond = 'Platinado/Perfeitos';
          } else if (StorageService && StorageService.normalizeCompletionCondition) {
            cond = StorageService.normalizeCompletionCondition(g.completionCondition, Boolean(g.isPlatinum));
          } else {
            const raw = (g.completionCondition || '').toLowerCase().trim();
            if (raw.includes('platina') || raw.includes('100%') || raw.includes('perfeit')) {
              cond = 'Platinado/Perfeitos';
            } else if (raw.includes('reduz') || raw.includes('any%') || raw.includes('curt') || raw.includes('rush') || raw.includes('principal') || raw.includes('rapida') || raw.includes('rápida') || raw.includes('historia') || raw.includes('história')) {
              cond = 'Condição Reduzida';
            } else if (raw.includes('sem fim') || raw.includes('infinit') || raw.includes('mmo') || raw.includes('multi') || raw.includes('endless')) {
              cond = 'Jogo sem fim';
            }
          }

          if (counts[cond] !== undefined) {
            counts[cond]++;
          } else {
            counts['Condição Padrão']++;
          }
        });

        return [
          { name: 'Platinado / Perfeitos', count: counts['Platinado/Perfeitos'], percentage: total > 0 ? Math.round((counts['Platinado/Perfeitos'] / total) * 100) : 0, color: 'amber', icon: 'award' },
          { name: 'Condição Padrão', count: counts['Condição Padrão'], percentage: total > 0 ? Math.round((counts['Condição Padrão'] / total) * 100) : 0, color: 'emerald', icon: 'check-circle-2' },
          { name: 'Condição Reduzida', count: counts['Condição Reduzida'], percentage: total > 0 ? Math.round((counts['Condição Reduzida'] / total) * 100) : 0, color: 'blue', icon: 'fast-forward' },
          { name: 'Jogo Sem Fim', count: counts['Jogo sem fim'], percentage: total > 0 ? Math.round((counts['Jogo sem fim'] / total) * 100) : 0, color: 'purple', icon: 'infinity' }
        ];
      });

      const topLongestGames = computed(() => {
        const parseHours = (g) => {
          if (g.playtimeHours !== undefined && g.playtimeHours !== null && !isNaN(Number(g.playtimeHours))) {
            return Number(g.playtimeHours);
          }
          if (g.playtime) {
            const pt = parsePlaytimeInput(g.playtime);
            return pt ? pt.hours : 0;
          }
          return 0;
        };

        return [...(games.value || [])]
          .filter(g => parseHours(g) > 0)
          .sort((a, b) => parseHours(b) - parseHours(a))
          .slice(0, 10);
      });

      // =======================================================================
      // NAVEGAÇÃO ENTRE TELAS E ABAS DE ANO
      // =======================================================================
      const setActivePage = (page) => {
        activePage.value = page;
        window.scrollTo({ top: 0, behavior: 'smooth' });
        if (page === 'activity') {
          onOpenActivityPage();
        } else if (page === 'profile') {
          if (isPublicViewMode.value && publicProfileUserId.value) {
            loadViewedProfileFollowCounts(publicProfileUserId.value);
          } else if (cloudUser.value) {
            loadActivityFollowSummary();
          }
        }
        refreshLucideIcons();
      };

      const selectYearTab = (year) => {
        selectedYearTab.value = year;
        try {
          localStorage.setItem('nota11_selected_year_tab', String(year));
        } catch (e) {}
        refreshLucideIcons();
      };

      const navigateToYear = (year) => {
        activePage.value = 'library';
        heroTab.value = 'finished';
        try {
          localStorage.setItem('nota11_hero_tab', 'finished');
        } catch (e) {}
        currentGrouping.value = 'year';
        selectYearTab(year);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      };

      // Indicador de salvamento
      const lastSavedText = ref('Salvo localmente');
      const isSaving = ref(false);

      // =======================================================================
      // OPERAÇÕES DE JOGOS (CRUD & FINALIZAÇÃO RÁPIDA)
      // =======================================================================

      // 1. FINALIZAR JOGO RÁPIDO ("Zerar Jogo")
      const openQuickFinish = (game) => {
        if (isPublicViewMode.value) return;
        gameToFinish.value = game;
        const today = new Date().toISOString().split('T')[0];
        const currentYear = new Date().getFullYear();
        const plat = game.platform || 'PC - Computador';
        const isReleaseOnly = isGameReleaseDateOnly(game);
        const isYearOnly = isGameYearOnly(game) || (!game.completionDate && game.completionYear && !isReleaseOnly);
        let dateMode = 'exact';
        if (isReleaseOnly) dateMode = 'releaseOnly';
        else if (isYearOnly) dateMode = 'yearOnly';

        quickFinishForm.value = {
          dateMode,
          completionDate: (isReleaseOnly || isYearOnly) ? '' : (game.completionDate || today),
          completionYear: game.completionYear || currentYear,
          isReleaseDateOnly: isReleaseOnly,
          releaseYear: game.releaseYear || game.completionYear || null,
          platform: plat,
          playtime: game.playtime || '20:00:00',
          playtimeHours: game.playtimeHours || 20,
          rating: 10,
          completionCondition: 'Condição Padrão',
          isHandheld: isPcPlatform(plat) ? (Boolean(game.isHandheld) || plat === 'PC - Steam Deck' || plat === 'PC - Rog Ally') : false,
          isEarlyAccess: Boolean(game.isEarlyAccess),
          isRecomp: Boolean(game.isRecomp),
          isPlatinum: false,
          isReplay: Boolean(game.isReplay || isGameReplay(game)),
          keepPlaying: Boolean(game.isNowPlaying),
          genre: game.genre || ''
        };
        isQuickFinishOpen.value = true;
        refreshLucideIcons();
      };

      const confirmQuickFinish = () => {
        if (!gameToFinish.value) return;
        const pt = parsePlaytimeInput(quickFinishForm.value.playtime);
        const dateMode = quickFinishForm.value.dateMode || (quickFinishForm.value.isReleaseDateOnly ? 'releaseOnly' : (quickFinishForm.value.completionDate ? 'exact' : 'yearOnly'));
        const isReleaseOnly = dateMode === 'releaseOnly';
        const isYearOnly = dateMode === 'yearOnly';

        let completionDate = null;
        if (dateMode === 'exact' && quickFinishForm.value.completionDate) {
          completionDate = quickFinishForm.value.completionDate;
        }

        let completionYear = Number(quickFinishForm.value.completionYear);
        if (!completionYear && completionDate) {
          completionYear = StorageService.extractCompletionYear(completionDate);
        }
        if (!completionYear) {
          completionYear = new Date().getFullYear();
        }

        const condition = quickFinishForm.value.completionCondition || 'Condição Padrão';
        const isPlat = condition === 'Platinado/Perfeitos';
        const isRep = Boolean(quickFinishForm.value.isReplay || gameToFinish.value.isReplay || isGameReplay(gameToFinish.value));
        const keepPlaying = Boolean(quickFinishForm.value.keepPlaying);

        const index = games.value.findIndex(g => g.id === gameToFinish.value.id);
        let finishedGameForShare = null;
        if (index !== -1) {
          const finalPlat = quickFinishForm.value.platform || games.value[index].platform || 'PC - Computador';
          const isHandheldFinal = isPcPlatform(finalPlat) ? (Boolean(quickFinishForm.value.isHandheld) || finalPlat === 'PC - Steam Deck' || finalPlat === 'PC - Rog Ally') : false;
          games.value[index] = {
            ...games.value[index],
            platform: finalPlat,
            status: 'Zerado',
            completionDate,
            completionYear,
            isReleaseDateOnly: isReleaseOnly,
            playtime: pt.str,
            playtimeHours: pt.hours,
            rating: Math.max(1, Math.min(11, quickFinishForm.value.rating || 10)),
            completionCondition: condition,
            isHandheld: isHandheldFinal,
            isEarlyAccess: Boolean(quickFinishForm.value.isEarlyAccess),
            isRecomp: Boolean(quickFinishForm.value.isRecomp),
            isPlatinum: isPlat,
            isReplay: isRep,
            isNowPlaying: keepPlaying,
            genre: quickFinishForm.value.genre || games.value[index].genre || '',
            updatedAt: new Date().toISOString()
          };
          finishedGameForShare = games.value[index];

          if (StorageService) {
            StorageService.saveGames(games.value);
            refreshStorageInfo();
          }
          
          if (keepPlaying) {
            showToast(`🏆 Parabéns! "${gameToFinish.value.title}" foi registrado como Zerado e mantido em Jogando Agora!`, 'success');
          } else {
            showToast(`🏆 Parabéns! "${gameToFinish.value.title}" foi registrado como Zerado!`, 'success');
          }
        }

        isQuickFinishOpen.value = false;
        gameToFinish.value = null;
        if (finishedGameForShare) {
          publishAutoGameActivity('finished', finishedGameForShare);
          openFinishSharePrompt(finishedGameForShare);
        }
        refreshLucideIcons();
      };

      // HELPERS DE SUBCATEGORIAS DE PC
      const getPcSubcategory = (platform) => {
        if (!platform) return 'PC - Computador';
        const p = String(platform).toLowerCase();
        if (p.includes('steam deck') || p.includes('deck')) return 'PC - Steam Deck';
        if (p.includes('rog ally') || p.includes('ally')) return 'PC - Rog Ally';
        return 'PC - Computador';
      };

      const setPcSubcategory = (sub) => {
        gameForm.value.platform = sub;
        gameForm.value.isHandheld = (sub === 'PC - Steam Deck' || sub === 'PC - Rog Ally');
      };

      const setQuickFinishPcSubcategory = (sub) => {
        quickFinishForm.value.platform = sub;
        quickFinishForm.value.isHandheld = (sub === 'PC - Steam Deck' || sub === 'PC - Rog Ally');
      };

      // LIMPAR RASCUNHO E REINICIAR FORMULÁRIO EM BRANCO
      const clearDraftAndReset = () => {
        if (StorageService) {
          StorageService.clearAddGameDraft();
        }
        hasSavedDraft.value = false;
        const today = new Date().toISOString().split('T')[0];
        const currentYear = new Date().getFullYear();
        const curStatus = gameForm.value.status || 'Zerado';

        gameForm.value = {
          id: null,
          title: '',
          platform: settings.value.defaultPlatform || 'PC - Computador',
          genre: '',
          status: curStatus,
          rating: curStatus === 'Zerado' ? 10 : null,
          completionDate: curStatus === 'Zerado' ? today : '',
          completionYear: curStatus === 'Zerado' ? currentYear : null,
          isReleaseDateOnly: false,
          releaseYear: null,
          playtime: '00:00:00',
          playtimeHours: 0,
          completionCondition: 'Condição Padrão',
          isHandheld: false,
          isEarlyAccess: false,
          isRecomp: false,
          isPlatinum: false,
          isReplay: false,
          isNowPlaying: false,
          priority: '',
          playingCategory: null,
          coverUrl: '',
          igdbId: ''
        };
        showToast('Rascunho descartado. Formulário limpo.', 'info');
        refreshLucideIcons();
      };

      let stayOnCollectionAfterSave = false;

      // 2. NOVO JOGO / EDITAR JOGO
      const openAddGame = (status = 'Zerado') => {
        if (isPublicViewMode.value) return;
        stayOnCollectionAfterSave = false;
        isEditMode.value = false;
        const today = new Date().toISOString().split('T')[0];
        const currentYear = new Date().getFullYear();

        const savedDraft = StorageService ? StorageService.loadAddGameDraft() : null;
        const hasValidDraft = StorageService ? StorageService.hasAddGameDraft() : false;

        if (savedDraft && hasValidDraft) {
          const draftMode = savedDraft.dateMode || (savedDraft.isReleaseDateOnly ? 'releaseOnly' : (savedDraft.completionDate ? 'exact' : 'yearOnly'));
          gameForm.value = {
            id: null,
            title: savedDraft.title || '',
            platform: savedDraft.platform || settings.value.defaultPlatform || 'PC - Computador',
            genre: savedDraft.genre || '',
            status: savedDraft.status || status,
            rating: savedDraft.rating !== undefined ? savedDraft.rating : (status === 'Zerado' ? 10 : null),
            dateMode: draftMode,
            completionDate: draftMode === 'exact' ? (savedDraft.completionDate || (status === 'Zerado' ? today : '')) : '',
            completionYear: savedDraft.completionYear || (status === 'Zerado' ? currentYear : null),
            isReleaseDateOnly: draftMode === 'releaseOnly',
            releaseYear: savedDraft.releaseYear || savedDraft.completionYear || null,
            playtime: savedDraft.playtime || '00:00:00',
            playtimeHours: savedDraft.playtimeHours || 0,
            completionCondition: savedDraft.completionCondition || 'Condição Padrão',
            isHandheld: Boolean(savedDraft.isHandheld),
            isEarlyAccess: Boolean(savedDraft.isEarlyAccess),
            isRecomp: Boolean(savedDraft.isRecomp),
            isPlatinum: Boolean(savedDraft.isPlatinum),
            isReplay: Boolean(savedDraft.isReplay),
            isNowPlaying: Boolean(savedDraft.isNowPlaying),
            priority: savedDraft.priority || '',
            playingCategory: savedDraft.playingCategory || null,
            coverUrl: savedDraft.coverUrl || '',
            igdbId: savedDraft.igdbId || ''
          };
          hasSavedDraft.value = true;
        } else {
          gameForm.value = {
            id: null,
            title: '',
            platform: settings.value.defaultPlatform || 'PC - Computador',
            genre: '',
            status: status,
            rating: status === 'Zerado' ? 10 : null,
            dateMode: 'exact',
            completionDate: status === 'Zerado' ? today : '',
            completionYear: status === 'Zerado' ? currentYear : null,
            isReleaseDateOnly: false,
            releaseYear: null,
            playtime: '00:00:00',
            playtimeHours: 0,
            completionCondition: 'Condição Padrão',
            isHandheld: false,
            isEarlyAccess: false,
            isRecomp: false,
            isPlatinum: false,
            isReplay: false,
            isNowPlaying: false,
            priority: '',
            playingCategory: null,
            coverUrl: '',
            igdbId: ''
          };
          hasSavedDraft.value = false;
        }
        isAddEditOpen.value = true;
        refreshLucideIcons();
      };

      const openAddGameWithCategory = (shelfId) => {
        if (isPublicViewMode.value) return;
        openAddGame('Jogando');
        gameForm.value.playingCategory = (shelfId && shelfId !== 'uncategorized') ? shelfId : null;
      };

      const openEditGame = (game) => {
        if (isPublicViewMode.value) return;
        isEditMode.value = true;
        const pt = parsePlaytimeInput(game.playtime || game.playtimeHours || 0);
        const condition = game.completionCondition || (game.isPlatinum ? 'Platinado/Perfeitos' : 'Condição Padrão');
        const isPlat = Boolean(game.isPlatinum) || condition === 'Platinado/Perfeitos';
        const year = game.completionYear || (game.completionDate ? StorageService.extractCompletionYear(game.completionDate) : null);
        const plat = game.platform || 'PC - Computador';
        const isReleaseOnly = isGameReleaseDateOnly(game);
        const isYearOnly = isGameYearOnly(game) || (!game.completionDate && game.completionYear && !isReleaseOnly);
        let dateMode = 'exact';
        if (isReleaseOnly) dateMode = 'releaseOnly';
        else if (isYearOnly) dateMode = 'yearOnly';

        gameForm.value = {
          id: game.id,
          title: game.title || '',
          platform: plat,
          genre: game.genre || '',
          status: game.status || 'Zerado',
          rating: game.rating ?? 10,
          dateMode: dateMode,
          completionDate: (isReleaseOnly || isYearOnly) ? '' : (game.completionDate || ''),
          completionYear: year,
          isReleaseDateOnly: isReleaseOnly,
          releaseYear: game.releaseYear || year,
          playtime: pt.str,
          playtimeHours: pt.hours,
          completionCondition: condition,
          isHandheld: isPcPlatform(plat) ? (Boolean(game.isHandheld) || plat === 'PC - Steam Deck' || plat === 'PC - Rog Ally') : false,
          isEarlyAccess: Boolean(game.isEarlyAccess),
          isRecomp: Boolean(game.isRecomp),
          isPlatinum: isPlat,
          isReplay: Boolean(game.isReplay || isGameReplay(game)),
          isNowPlaying: Boolean(game.isNowPlaying),
          priority: game.priority || '',
          playingCategory: game.playingCategory || null,
          coverUrl: game.coverUrl || '',
          igdbId: game.igdbId || ''
        };
        isAddEditOpen.value = true;
        refreshLucideIcons();
      };

      const saveGameForm = () => {
        if (isPublicViewMode.value) return;
        const title = (gameForm.value.title || '').trim();
        if (!title) {
          showToast('O título do jogo é obrigatório.', 'error');
          return;
        }

        const pt = parsePlaytimeInput(gameForm.value.playtime);
        const isZerado = gameForm.value.status === 'Zerado';
        const dateMode = gameForm.value.dateMode || (gameForm.value.isReleaseDateOnly ? 'releaseOnly' : (gameForm.value.completionDate ? 'exact' : 'yearOnly'));
        const isReleaseOnly = isZerado && dateMode === 'releaseOnly';
        const isYearOnly = isZerado && dateMode === 'yearOnly';

        let completionDate = null;
        if (isZerado && dateMode === 'exact' && gameForm.value.completionDate) {
          completionDate = gameForm.value.completionDate;
        }

        let completionYear = null;
        if (isZerado) {
          completionYear = Number(gameForm.value.completionYear);
          if (!completionYear && completionDate) {
            completionYear = StorageService.extractCompletionYear(completionDate);
          }
          if (!completionYear) {
            completionYear = new Date().getFullYear();
          }
        }
        
        const isPlat = gameForm.value.status === 'Backlog'
          ? Boolean(gameForm.value.isPlatinum)
          : (gameForm.value.status === 'Zerado' ? (gameForm.value.completionCondition === 'Platinado/Perfeitos' || Boolean(gameForm.value.isPlatinum)) : false);
        const condition = gameForm.value.status === 'Backlog'
          ? (isPlat ? 'Platinado/Perfeitos' : 'Condição Padrão')
          : (gameForm.value.status === 'Zerado' ? (gameForm.value.completionCondition || 'Condição Padrão') : 'Condição Padrão');

        const ratingVal = gameForm.value.status === 'Zerado' ? Math.max(1, Math.min(11, gameForm.value.rating || 10)) : null;
        const priorityVal = (gameForm.value.status === 'Jogando' || gameForm.value.status === 'Backlog' || gameForm.value.isNowPlaying) ? (gameForm.value.priority || null) : null;
        const playingCategoryVal = (gameForm.value.status === 'Jogando' || gameForm.value.isNowPlaying) ? (gameForm.value.playingCategory || null) : null;
        const plat = gameForm.value.platform || 'PC - Computador';
        const isHandheldVal = isPcPlatform(plat) ? (Boolean(gameForm.value.isHandheld) || plat === 'PC - Steam Deck' || plat === 'PC - Rog Ally') : false;
        const isNowPlayingVal = gameForm.value.status === 'Zerado' ? Boolean(gameForm.value.isNowPlaying) : (gameForm.value.status === 'Jogando');

        // Se a capa estiver vazia, gera o SVG elegante de fallback
        let cover = (gameForm.value.coverUrl || '').trim();
        if (!cover && PlaceholderGenerator) {
          cover = PlaceholderGenerator.generate(title, plat);
        }

        let justFinishedGame = null;
        let autoActivityEvent = null;
        if (isEditMode.value && gameForm.value.id) {
          // Atualizar
          const idx = games.value.findIndex(g => g.id === gameForm.value.id);
          if (idx !== -1) {
            const prevStatus = games.value[idx].status;
            const wasZerado = prevStatus === 'Zerado';
            games.value[idx] = {
              ...games.value[idx],
              title,
              platform: plat,
              genre: (gameForm.value.genre || '').trim(),
              status: gameForm.value.status,
              rating: ratingVal,
              completionDate,
              completionYear,
              playtime: pt.str,
              playtimeHours: pt.hours,
              completionCondition: condition,
              isHandheld: isHandheldVal,
              isEarlyAccess: Boolean(gameForm.value.isEarlyAccess),
              isRecomp: Boolean(gameForm.value.isRecomp),
              isReleaseDateOnly: isReleaseOnly,
              isPlatinum: isPlat,
              isReplay: Boolean(gameForm.value.isReplay),
              isNowPlaying: isNowPlayingVal,
              priority: priorityVal,
              playingCategory: playingCategoryVal,
              coverUrl: cover,
              igdbId: (gameForm.value.igdbId || '').trim() || null,
              updatedAt: new Date().toISOString()
            };
            if (!wasZerado && gameForm.value.status === 'Zerado') {
              justFinishedGame = games.value[idx];
              autoActivityEvent = { type: 'finished', game: games.value[idx] };
            } else if (prevStatus !== 'Jogando' && gameForm.value.status === 'Jogando') {
              autoActivityEvent = { type: 'playing', game: games.value[idx] };
            } else if (prevStatus !== 'Backlog' && gameForm.value.status === 'Backlog') {
              autoActivityEvent = { type: 'backlog', game: games.value[idx] };
            }
            if (StorageService) {
              StorageService.saveGames(games.value);
            }
            showToast(`Jogo "${title}" atualizado com sucesso!`, 'success');
          }
        } else {
          // Criar Novo
          const titleKey = title.trim().toLowerCase();
          const autoReplay = Boolean(gameForm.value.isReplay || games.value.some(g => (g.title || '').trim().toLowerCase() === titleKey));
          const newGame = {
            id: 'game_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
            title,
            platform: plat,
            genre: (gameForm.value.genre || '').trim(),
            status: gameForm.value.status,
            rating: ratingVal,
            completionDate,
            completionYear,
            playtime: pt.str,
            playtimeHours: pt.hours,
            completionCondition: condition,
            isHandheld: isHandheldVal,
            isEarlyAccess: Boolean(gameForm.value.isEarlyAccess),
            isRecomp: Boolean(gameForm.value.isRecomp),
            isReleaseDateOnly: isReleaseOnly,
            isPlatinum: isPlat,
            isReplay: autoReplay,
            isNowPlaying: isNowPlayingVal,
            priority: priorityVal,
            playingCategory: playingCategoryVal,
            coverUrl: cover,
            igdbId: (gameForm.value.igdbId || '').trim() || null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          };
          games.value.unshift(newGame);
          if (gameForm.value.status === 'Zerado') {
            justFinishedGame = newGame;
            autoActivityEvent = { type: 'finished', game: newGame };
          } else if (gameForm.value.status === 'Jogando') {
            autoActivityEvent = { type: 'playing', game: newGame };
          } else if (gameForm.value.status === 'Backlog') {
            autoActivityEvent = { type: 'backlog', game: newGame };
          }
          if (StorageService) {
            StorageService.saveGames(games.value);
            StorageService.clearAddGameDraft();
          }
          hasSavedDraft.value = false;
          showToast(`Jogo "${title}" adicionado à sua lista!`, 'success');
        }

        if (autoActivityEvent) {
          publishAutoGameActivity(autoActivityEvent.type, autoActivityEvent.game);
        }

        const shouldStayInCollection = stayOnCollectionAfterSave && heroTab.value === 'collection';
        stayOnCollectionAfterSave = false;

        if (!shouldStayInCollection) {
          if (gameForm.value.status === 'Zerado') {
            setHeroTab('finished');
          } else if (gameForm.value.status === 'Jogando') {
            setHeroTab('nowPlaying');
          } else if (gameForm.value.status === 'Backlog') {
            setHeroTab('backlog');
          }
        }

        isAddEditOpen.value = false;
        if (justFinishedGame && !shouldStayInCollection) {
          openFinishSharePrompt(justFinishedGame);
        }
        refreshLucideIcons();
      };

      // 3. VINCULAR / DESVINCULAR JOGOS ZERADOS EM "JOGANDO AGORA"
      const toggleNowPlayingStatus = (game) => {
        if (isPublicViewMode.value || !game) return;
        const idx = games.value.findIndex(g => g.id === game.id);
        if (idx === -1) return;

        if (games.value[idx].status === 'Zerado') {
          const nextState = !Boolean(games.value[idx].isNowPlaying);
          games.value[idx].isNowPlaying = nextState;
          games.value[idx].updatedAt = new Date().toISOString();
          if (detailGame.value && detailGame.value.id === game.id) {
            detailGame.value.isNowPlaying = nextState;
          }
          if (StorageService) {
            StorageService.saveGames(games.value);
            refreshStorageInfo();
          }
          if (nextState) {
            publishAutoGameActivity('playing', games.value[idx]);
            showToast(`🎮 "${game.title}" agora também está sendo exibido na seção Jogando Agora!`, 'success');
          } else {
            showToast(`"${game.title}" removido de Jogando Agora (permanece na sua Biblioteca de Zerados).`, 'info');
          }
        } else {
          openQuickFinish(games.value[idx]);
        }
        refreshLucideIcons();
      };

      const removeFromNowPlaying = (game) => {
        if (isPublicViewMode.value || !game) return;
        const idx = games.value.findIndex(g => g.id === game.id);
        if (idx === -1) return;

        if (games.value[idx].status === 'Zerado') {
          games.value[idx].isNowPlaying = false;
          games.value[idx].updatedAt = new Date().toISOString();
          if (detailGame.value && detailGame.value.id === game.id) {
            detailGame.value.isNowPlaying = false;
          }
          if (StorageService) {
            StorageService.saveGames(games.value);
            refreshStorageInfo();
          }
          showToast(`"${game.title}" foi removido da seção Jogando Agora (permanece na sua Biblioteca de Zerados).`, 'info');
        } else {
          openDeleteConfirm(games.value[idx]);
        }
        refreshLucideIcons();
      };

      const openPickFinishedGameModal = () => {
        pickFinishedSearchQuery.value = '';
        isPickFinishedGameOpen.value = true;
        refreshLucideIcons();
      };

      const finishedGamesForPicker = computed(() => {
        const query = (pickFinishedSearchQuery.value || '').trim().toLowerCase();
        return finishedGames.value.filter(g => {
          if (!query) return true;
          return (g.title || '').toLowerCase().includes(query) ||
                 (g.platform || '').toLowerCase().includes(query) ||
                 (g.genre || '').toLowerCase().includes(query) ||
                 String(g.completionYear || '').includes(query);
        });
      });

      const onStatusChange = () => {
        if (gameForm.value.status === 'Zerado') {
          if (gameForm.value.rating === null || gameForm.value.rating === undefined) {
            gameForm.value.rating = 10;
          }
          if (!gameForm.value.isReleaseDateOnly && !gameForm.value.completionDate) {
            gameForm.value.completionDate = new Date().toISOString().split('T')[0];
          }
        } else {
          gameForm.value.rating = null;
          gameForm.value.completionDate = '';
        }
      };

      // =======================================================================
      // ATALHO PARA BUSCA NO GOOGLE IMAGENS
      // =======================================================================
      const openGoogleImages = (title) => {
        const cleanTitle = (title || gameForm.value.title || '').trim();
        const query = cleanTitle ? `${cleanTitle} game cover` : 'game cover';
        const url = `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(query)}`;
        window.open(url, '_blank', 'noopener,noreferrer');
      };

      // =======================================================================
      // INTEGRAÇÃO COM IGDB (INTERNET GAME DATABASE / TWITCH)
      // =======================================================================
      const openScraperModal = () => {
        igdbForm.value.clientId = settings.value.igdb_client_id || igdbForm.value.clientId;
        igdbForm.value.clientSecret = settings.value.igdb_client_secret || igdbForm.value.clientSecret;
        igdbForm.value.accessToken = settings.value.igdb_access_token || igdbForm.value.accessToken;
        igdbForm.value.proxy = settings.value.igdb_proxy || igdbForm.value.proxy;
        scraperState.value.isFinished = false;
        scraperState.value.log = [];
        isScraperModalOpen.value = true;
        refreshLucideIcons();
      };

      const saveScraperCredentials = () => {
        const nextClientId = (igdbForm.value.clientId || '').trim();
        const nextClientSecret = (igdbForm.value.clientSecret || '').trim();
        const prevClientId = (settings.value.igdb_client_id || '').trim();
        const prevClientSecret = (settings.value.igdb_client_secret || '').trim();

        // Se o usuário alterou Client ID ou Client Secret, invalida o token antigo em cache imediatamente
        const credsChanged = nextClientId !== prevClientId || nextClientSecret !== prevClientSecret;
        if (credsChanged) {
          igdbForm.value.accessToken = '';
          settings.value.igdb_access_token = '';
          settings.value.igdb_token_expiry = 0;
          if (IgdbService && typeof IgdbService.clearCache === 'function') {
            IgdbService.clearCache();
          }
        }

        if (igdbForm.value.rememberCredentials && StorageService) {
          settings.value.igdb_client_id = nextClientId;
          settings.value.igdb_client_secret = nextClientSecret;
          settings.value.igdb_access_token = (igdbForm.value.accessToken || '').trim();
          settings.value.igdb_proxy = (igdbForm.value.proxy || '').trim();
          StorageService.saveSettings(settings.value);
        }
      };

      const getScraperCredentials = () => {
        return {
          clientId: (igdbForm.value.clientId || settings.value.igdb_client_id || '').trim(),
          clientSecret: (igdbForm.value.clientSecret || settings.value.igdb_client_secret || '').trim(),
          accessToken: (igdbForm.value.accessToken || settings.value.igdb_access_token || '').trim(),
          tokenExpiry: Number(settings.value.igdb_token_expiry || 0),
          proxyUrl: (igdbForm.value.proxy || settings.value.igdb_proxy || '').trim()
        };
      };

      const openGenreReviewModal = () => {
        igdbForm.value.targetMode = 'genres_only';
        igdbForm.value.scanMode = 'missing_only';
        openScraperModal();
      };

      const parseGameGenres = (gameOrString) => {
        if (!gameOrString) return [];
        const raw = typeof gameOrString === 'object' ? gameOrString.genre : gameOrString;
        return StorageService ? StorageService.parseGenres(raw) : (raw ? [raw] : []);
      };

      const filterBySpecificGenre = (genreName) => {
        genreFilter.value = genreName;
        activePage.value = 'library';
        heroTab.value = 'finished';
        try {
          localStorage.setItem('nota11_hero_tab', 'finished');
        } catch (e) {}
        refreshLucideIcons();
      };

      const startBatchScrape = async () => {
        const creds = getScraperCredentials();
        let useServerEdgeSecrets = false;

        if (!creds.clientId || (!creds.clientSecret && !creds.accessToken)) {
          if (IgdbService && typeof IgdbService.checkEdgeProxyHealth === 'function') {
            const health = await IgdbService.checkEdgeProxyHealth();
            if (health && health.ok && health.hasServerSecrets) {
              useServerEdgeSecrets = true;
            }
          }
          if (!useServerEdgeSecrets) {
            showToast('Por favor, informe seu Client ID e Client Secret do IGDB/Twitch.', 'error');
            return;
          }
        }

        saveScraperCredentials();

        const allGames = games.value;
        if (allGames.length === 0) {
          showToast('Nenhum jogo na lista para escanear.', 'info');
          return;
        }

        scraperState.value.isRunning = true;
        scraperState.value.shouldCancel = false;
        scraperState.value.isFinished = false;
        scraperState.value.total = allGames.length;
        scraperState.value.current = 0;
        scraperState.value.successCount = 0;
        scraperState.value.skippedCount = 0;
        scraperState.value.failedCount = 0;
        scraperState.value.log = [];

        const mode = igdbForm.value.scanMode || 'missing_only';
        const target = igdbForm.value.targetMode || 'covers_and_genres'; // 'covers_and_genres' | 'genres_only' | 'covers_only'

        // Pré-autenticação para validar/obter token (quando usando credenciais informadas localmente)
        if (!useServerEdgeSecrets) {
          try {
            const auth = await IgdbService.getAccessToken(creds.clientId, creds.clientSecret, creds.accessToken, creds.tokenExpiry);
            creds.accessToken = auth.accessToken;
            creds.tokenExpiry = Date.now() + (auth.expiresIn * 1000);
            settings.value.igdb_access_token = auth.accessToken;
            settings.value.igdb_token_expiry = creds.tokenExpiry;
            if (StorageService) StorageService.saveSettings(settings.value);
          } catch (authErr) {
            scraperState.value.isRunning = false;
            showToast(authErr.message, 'error');
            return;
          }
        }

        for (let i = 0; i < allGames.length; i++) {
          if (scraperState.value.shouldCancel) {
            scraperState.value.log.unshift({
              type: 'info',
              time: new Date().toLocaleTimeString(),
              message: '⛔ Processamento cancelado pelo usuário.'
            });
            break;
          }

          const game = allGames[i];
          scraperState.value.current = i + 1;
          scraperState.value.currentGameTitle = game.title;

          const hasRealCover = !IgdbService.isPlaceholderCover(game.coverUrl);
          const hasGenre = Boolean(game.genre && game.genre.trim() !== '');

          // Checagem de skip dependendo do targetMode e scanMode
          if (mode === 'missing_only') {
            if (target === 'genres_only' && hasGenre) {
              scraperState.value.skippedCount++;
              scraperState.value.log.unshift({
                type: 'skip',
                time: new Date().toLocaleTimeString(),
                message: `⏭️ [Ignorado] "${game.title}" (gêneros já cadastrados: ${game.genre})`
              });
              continue;
            } else if (target === 'covers_only' && hasRealCover) {
              scraperState.value.skippedCount++;
              scraperState.value.log.unshift({
                type: 'skip',
                time: new Date().toLocaleTimeString(),
                message: `⏭️ [Ignorado] "${game.title}" (já possui capa)`
              });
              continue;
            } else if (target === 'covers_and_genres' && hasRealCover && hasGenre) {
              scraperState.value.skippedCount++;
              scraperState.value.log.unshift({
                type: 'skip',
                time: new Date().toLocaleTimeString(),
                message: `⏭️ [Ignorado] "${game.title}" (capa e gêneros completos)`
              });
              continue;
            }
          }

          try {
            const result = await IgdbService.getBestCoverForGame(game.title, game.platform, creds);
            if (result) {
              let updatedAny = false;
              let logDetails = [];

              // Atualização de Capa
              if (target !== 'genres_only') {
                if (result.coverUrl && (mode === 'replace_all' || !hasRealCover)) {
                  game.coverUrl = result.coverUrl;
                  updatedAny = true;
                  logDetails.push('Capa atualizada');
                }
              }

              // Atualização de Gêneros
              if (target !== 'covers_only') {
                const formattedGenre = StorageService && result.genre ? StorageService.formatGenres(result.genre) : (result.genre || '');
                if (formattedGenre && (mode === 'replace_all' || !hasGenre)) {
                  game.genre = formattedGenre;
                  updatedAny = true;
                  logDetails.push(`Gêneros: ${formattedGenre}`);
                }
              }

              if (updatedAny) {
                game.updatedAt = new Date().toISOString();
                scraperState.value.successCount++;
                scraperState.value.log.unshift({
                  type: 'success',
                  time: new Date().toLocaleTimeString(),
                  message: `✅ [IGDB] "${game.title}" (${logDetails.join(' | ') || 'Atualizado'})`
                });
                if (StorageService) {
                  StorageService.saveGames(games.value);
                }
              } else {
                scraperState.value.skippedCount++;
                scraperState.value.log.unshift({
                  type: 'skip',
                  time: new Date().toLocaleTimeString(),
                  message: `⏭️ [Sem novos dados] "${game.title}"`
                });
              }
            } else {
              scraperState.value.failedCount++;
              scraperState.value.log.unshift({
                type: 'fail',
                time: new Date().toLocaleTimeString(),
                message: `⚠️ [Não Encontrado] "${game.title}" no IGDB`
              });
            }
          } catch (err) {
            console.error(err);
            scraperState.value.failedCount++;
            scraperState.value.log.unshift({
              type: 'error',
              time: new Date().toLocaleTimeString(),
              message: `❌ [Erro] "${game.title}": ${err.message}`
            });
            if (err.isAuthError || (err.message && err.message.includes('Client ID ou Client Secret incorretos'))) {
              showToast(err.message, 'error');
              break;
            }
          }

          // Delay de 250ms para respeitar limites da API do IGDB (4 req/s)
          await new Promise(resolve => setTimeout(resolve, 250));
        }

        scraperState.value.isRunning = false;
        scraperState.value.isFinished = true;
        scraperState.value.currentGameTitle = '';

        if (StorageService) {
          StorageService.saveGames(games.value);
        }

        showToast(
          `Processamento IGDB finalizado! ${scraperState.value.successCount} jogos atualizados, ${scraperState.value.skippedCount} ignorados.`,
          scraperState.value.successCount > 0 ? 'success' : 'info'
        );
        refreshLucideIcons();
      };

      const cancelBatchScrape = () => {
        scraperState.value.shouldCancel = true;
      };

      // ----------------------------------------------------------------------
      // BUSCA DE JOGO POR ID DO IGDB (CAPA E GÊNERO AUTOMÁTICOS)
      // ----------------------------------------------------------------------
      const isFetchingIgdbId = ref(false);

      const fetchFromIgdbById = async () => {
        const idInput = (gameForm.value.igdbId || '').trim();
        if (!idInput) {
          showToast('Por favor, digite o ID numérico ou link do jogo no IGDB.', 'warning');
          return;
        }

        const cleanInput = idInput.replace(/^(id\s*[:=]?\s*|#)/i, '').trim();
        const isNumeric = /^\d+$/.test(cleanInput);
        const creds = getScraperCredentials();

        // Se for estritamente um ID numérico puro e não houver credenciais nem backend local
        if (isNumeric && !creds.clientId && !creds.accessToken && !StorageService?.isLocalNativeServer?.()) {
          openScraperModal();
          showToast('Para consultar por ID numérico puro, configure seu Client ID e Client Secret nas configurações do IGDB ou cole o link do jogo.', 'info');
          return;
        }

        isFetchingIgdbId.value = true;
        try {
          if (!IgdbService || typeof IgdbService.getGameById !== 'function') {
            showToast('Serviço do IGDB não disponível no momento.', 'error');
            return;
          }

          const gameData = await IgdbService.getGameById(idInput, gameForm.value.platform, creds);
          if (gameData) {
            // Atualiza Capa em alta definição
            if (gameData.coverUrl) {
              gameForm.value.coverUrl = gameData.coverUrl;
            }

            // Atualiza Gênero(s)
            if (gameData.genre) {
              gameForm.value.genre = StorageService ? StorageService.formatGenres(gameData.genre) : gameData.genre;
            }

            // Preenche o título oficial do IGDB se o campo estiver vazio
            if (!gameForm.value.title || !gameForm.value.title.trim()) {
              gameForm.value.title = gameData.title;
            }

            // Normaliza o ID para o ID numérico canônico do IGDB
            if (gameData.id) {
              gameForm.value.igdbId = String(gameData.id);
            }

            // Atualiza candidatos alternativos de capa
            if (gameData.candidateCovers && gameData.candidateCovers.length > 0) {
              singleScraperState.value.candidates = [gameData];
            }

            showToast(`Dados importados do IGDB: "${gameData.title}" (Capa e Gênero)!`, 'success');
            refreshLucideIcons();
          } else {
            showToast(`Nenhum jogo encontrado no IGDB com o ID/link "${idInput}".`, 'error');
          }
        } catch (err) {
          console.error('Erro ao buscar jogo por ID no IGDB:', err);
          if (err.isAuthError) {
            openScraperModal();
            showToast('Erro de autenticação no IGDB: verifique suas credenciais no painel.', 'error');
          } else {
            showToast(`Falha ao consultar IGDB: ${err.message || 'Erro de conexão'}`, 'error');
          }
        } finally {
          isFetchingIgdbId.value = false;
          refreshLucideIcons();
        }
      };

      // ----------------------------------------------------------------------
      // PROTEÇÃO CONTRA FECHAMENTO ACIDENTAL DE MODAIS (SELEÇÃO DE TEXTO / DRAG)
      // ----------------------------------------------------------------------
      let _modalBackdropMouseDownTarget = null;

      const handleModalBackdropMouseDown = (event) => {
        _modalBackdropMouseDownTarget = event.target;
      };

      const handleModalBackdropClick = (event, closeCallback) => {
        // Se o clique começou em um input/texto dentro do modal e o mouse foi solto no backdrop, NUNCA fecha!
        if (_modalBackdropMouseDownTarget !== event.currentTarget || event.target !== event.currentTarget) {
          return;
        }

        // Se houver qualquer texto selecionado na tela no momento do clique, NUNCA fecha!
        const selection = window.getSelection ? window.getSelection().toString() : '';
        if (selection && selection.trim().length > 0) {
          return;
        }

        if (typeof closeCallback === 'function') {
          closeCallback();
        }
      };

      // ----------------------------------------------------------------------
      // BUSCA DE CAPA INDIVIDUAL (IGDB)
      // ----------------------------------------------------------------------
      let scraperSearchDebounceTimer = null;
      let scraperSearchSequence = 0;

      const executeScraperSearch = async (titleToSearch, isBackgroundLiveSearch = false) => {
        const cleanTitle = (titleToSearch || '').trim();
        if (!cleanTitle) {
          singleScraperState.value.candidates = [];
          return;
        }

        const seq = ++scraperSearchSequence;
        singleScraperState.value.isSearching = true;
        singleScraperState.value.candidates = [];
        refreshLucideIcons();

        const creds = getScraperCredentials();

        try {
          const igdbInstance = IgdbService || (typeof window !== 'undefined' && (window.IgdbService || window.IGDBService));
          if (!igdbInstance || typeof igdbInstance.searchGames !== 'function') {
            throw new Error('Serviço de busca do IGDB não disponível. Atualize a página.');
          }

          const results = await igdbInstance.searchGames(cleanTitle, gameForm.value.platform, creds);

          // Se outra pesquisa foi disparada enquanto esta estava em voo, descarta resultado obsoleto
          if (seq !== scraperSearchSequence) return;

          if (results && results.length > 0) {
            singleScraperState.value.candidates = results;
            if (!isBackgroundLiveSearch) {
              showToast(`${results.length} jogos encontrados no IGDB!`, 'success');
            }
          } else {
            singleScraperState.value.candidates = [];
            if (!isBackgroundLiveSearch) {
              showToast(`Nenhum resultado encontrado para "${cleanTitle}".`, 'info');
            }
          }
        } catch (err) {
          if (seq !== scraperSearchSequence) return;
          console.error('Erro na pesquisa de capa:', err);
          const isActionableError = Boolean(err && (err.isAuthError || err.isJwtError || err.isNotDeployed));
          if (!isBackgroundLiveSearch || isActionableError) {
            showToast(err.message || 'Erro ao buscar dados do jogo', 'error');
          }
        } finally {
          if (seq === scraperSearchSequence) {
            singleScraperState.value.isSearching = false;
            refreshLucideIcons();
          }
        }
      };

      // Chamado a partir do formulário de Adicionar Jogo
      const openAndSearchFromGameForm = () => {
        const title = (gameForm.value.title || '').trim();
        singleScraperState.value.query = title;
        isScraperPickerOpen.value = true;
        singleScraperState.value.candidates = [];
        refreshLucideIcons();

        if (title) {
          executeScraperSearch(title, false);
        }
      };

      // Disparado no evento @input do campo de busca do modal (debounced live search)
      const onScraperQueryInput = () => {
        if (scraperSearchDebounceTimer) {
          clearTimeout(scraperSearchDebounceTimer);
        }
        const query = (singleScraperState.value.query || '').trim();
        if (!query) {
          scraperSearchSequence++;
          singleScraperState.value.isSearching = false;
          singleScraperState.value.candidates = [];
          return;
        }

        scraperSearchDebounceTimer = setTimeout(() => {
          executeScraperSearch(query, true);
        }, 400);
      };

      // Disparado ao pressionar Enter ou clicar em "Buscar" no modal
      const submitScraperModalSearch = () => {
        if (scraperSearchDebounceTimer) {
          clearTimeout(scraperSearchDebounceTimer);
        }
        const query = (singleScraperState.value.query || '').trim();
        if (query) {
          executeScraperSearch(query, false);
        } else {
          singleScraperState.value.candidates = [];
        }
      };

      // Compatibilidade retroativa caso chamado como searchSingleGameScreenScraper
      const searchSingleGameScreenScraper = (overrideTitle = null) => {
        if (typeof overrideTitle === 'string' && overrideTitle.trim()) {
          singleScraperState.value.query = overrideTitle.trim();
          submitScraperModalSearch();
        } else {
          openAndSearchFromGameForm();
        }
      };

      const handleCoverPickerImageError = (event, candidate, cover = null) => {
        if (cover) {
          cover.isBroken = true;
        }
        event.target.onerror = null;

        if (cover && cover.fallbackUrl && event.target.src !== cover.fallbackUrl) {
          event.target.src = cover.fallbackUrl;
          return;
        }

        if (candidate) {
          if (candidate.fallbackCoverUrl && event.target.src !== candidate.fallbackCoverUrl) {
            event.target.src = candidate.fallbackCoverUrl;
            return;
          }
          if (candidate.candidateCovers && Array.isArray(candidate.candidateCovers)) {
            const altCover = candidate.candidateCovers.find(c => !c.isBroken && c.url && c.url !== event.target.src);
            if (altCover) {
              event.target.src = altCover.url;
              return;
            }
          }
        }

        if (window.PlaceholderGenerator) {
          event.target.src = window.PlaceholderGenerator.generate(candidate?.title || 'Jogo', candidate?.platform || 'PC');
        }
      };

      const applyScraperCover = (coverUrl, genre = '', candidate = null) => {
        if (coverUrl) {
          gameForm.value.coverUrl = coverUrl;
        }
        if (genre) {
          gameForm.value.genre = StorageService ? StorageService.formatGenres(genre) : genre;
        }
        if (candidate) {
          if (candidate.title) {
            gameForm.value.title = candidate.title;
          }
          if (candidate.releaseYear) {
            gameForm.value.releaseYear = candidate.releaseYear;
            if (gameForm.value.status === 'Zerado') {
              if (gameForm.value.dateMode === 'releaseOnly' || gameForm.value.isReleaseDateOnly) {
                gameForm.value.completionYear = candidate.releaseYear;
                gameForm.value.isReleaseDateOnly = true;
                gameForm.value.completionDate = '';
              } else if (!gameForm.value.completionYear) {
                gameForm.value.completionYear = candidate.releaseYear;
              }
            } else if (!gameForm.value.completionYear) {
              gameForm.value.completionYear = candidate.releaseYear;
            }
          }
          if (candidate.id && !String(candidate.id).startsWith('steam_')) {
            gameForm.value.igdbId = String(candidate.id);
          }
          // Se não há gênero preenchido mas temos o slug do IGDB, consulta gênero oficial em segundo plano
          if (!gameForm.value.genre && candidate.slug && window.IgdbService && typeof window.IgdbService.fetchGameViaWebReader === 'function') {
            window.IgdbService.fetchGameViaWebReader(candidate.slug, gameForm.value.platform, getScraperCredentials()).then(details => {
              if (details && details.genre && !gameForm.value.genre) {
                gameForm.value.genre = details.genre;
                showToast(`Gêneros atualizados: ${details.genre}`, 'info');
              }
            }).catch(() => {});
          }
        }
        isScraperPickerOpen.value = false;
        showToast('Jogo e capa aplicados com sucesso!', 'success');
        refreshLucideIcons();
      };

      const handleCoverFileUpload = async (event) => {
        const file = event.target.files && event.target.files[0];
        if (!file) return;
        try {
          if (window.ImageService) {
            const dataUrl = await window.ImageService.compressImageFile(file, 600, 900, 0.88);
            gameForm.value.coverUrl = dataUrl;
            showToast('Capa importada do computador com sucesso!', 'success');
          } else {
            const reader = new FileReader();
            reader.onload = (e) => {
              gameForm.value.coverUrl = e.target.result;
              showToast('Capa importada do computador!', 'success');
            };
            reader.readAsDataURL(file);
          }
        } catch (err) {
          showToast('Erro ao carregar imagem local: ' + (err.message || ''), 'error');
        } finally {
          event.target.value = '';
        }
      };

      const handleCoverPaste = async (event) => {
        const items = (event.clipboardData || event.originalEvent?.clipboardData)?.items;
        if (!items) return;
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          if (item.type && item.type.indexOf('image') !== -1) {
            const file = item.getAsFile();
            if (file) {
              try {
                if (window.ImageService) {
                  const dataUrl = await window.ImageService.compressImageFile(file, 600, 900, 0.88);
                  gameForm.value.coverUrl = dataUrl;
                  showToast('Capa colada da Área de Transferência com sucesso!', 'success');
                } else {
                  const reader = new FileReader();
                  reader.onload = (e) => {
                    gameForm.value.coverUrl = e.target.result;
                    showToast('Capa colada da Área de Transferência!', 'success');
                  };
                  reader.readAsDataURL(file);
                }
              } catch (err) {
                showToast('Erro ao processar imagem colada: ' + (err.message || ''), 'error');
              }
              break;
            }
          }
        }
      };

      // =======================================================================
      // IMPORTAÇÃO, EXPORTAÇÃO E BACKUP
      // =======================================================================
      const exportCsv = () => {
        if (!StorageService) return;
        const csvData = StorageService.exportToCsv(games.value);
        const today = new Date().toISOString().split('T')[0];
        StorageService.triggerDownload(csvData, `jogos_zerados_nota11_${today}.csv`, 'text/csv;charset=utf-8;');
        showToast('Exportação CSV realizada com sucesso!', 'success');
      };

      const handleCsvUpload = (event) => {
        const file = event.target.files[0];
        if (!file || !StorageService) return;

        const reader = new FileReader();
        reader.onload = (e) => {
          try {
            const content = e.target.result;
            const importedGames = StorageService.parseCsv(content);
            if (!importedGames || importedGames.length === 0) {
              showToast('Nenhum jogo válido encontrado no arquivo CSV.', 'error');
              return;
            }

            const existingTitles = new Set(games.value.map(g => (g.title || '').trim().toLowerCase()));
            const batchTitles = new Set();
            let addedCount = 0;

            // Insere todas as entradas do CSV sem descartar duplicatas, preservando a ordem original
            const newObjects = importedGames.map((item, idx) => {
              const titleKey = (item.title || '').trim().toLowerCase();
              const isReplay = Boolean(item.isReplay || existingTitles.has(titleKey) || batchTitles.has(titleKey));
              batchTitles.add(titleKey);

              const pt = parsePlaytimeInput(item.playtime || item.playtimeHours || 0);
              const condition = StorageService.normalizeCompletionCondition(item.completionCondition, Boolean(item.isPlatinum));
              const year = StorageService.extractCompletionYear(item.completionDate, item.completionYear);

              return {
                id: 'game_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7) + '_' + idx,
                title: item.title,
                platform: item.platform,
                genre: item.genre || '',
                status: 'Zerado',
                rating: item.rating ?? 10,
                completionDate: item.isReleaseDateOnly ? null : (item.completionDate || null),
                completionYear: year,
                playtime: pt.str,
                playtimeHours: pt.hours,
                completionCondition: condition,
                isHandheld: Boolean(item.isHandheld),
                isEarlyAccess: Boolean(item.isEarlyAccess),
                isRecomp: Boolean(item.isRecomp),
                isReleaseDateOnly: Boolean(item.isReleaseDateOnly),
                isPlatinum: condition === 'Platinado/Perfeitos',
                isReplay: isReplay,
                coverUrl: (item.coverUrl || '').trim() || (PlaceholderGenerator ? PlaceholderGenerator.generate(item.title, item.platform) : ''),
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
              };
            });

            games.value = [...newObjects, ...games.value];
            addedCount = newObjects.length;

            showToast(`Importação concluída! ${addedCount} jogos adicionados.`, 'success');
            isBackupOpen.value = false;
            event.target.value = '';
            refreshLucideIcons();
          } catch (err) {
            console.error(err);
            showToast('Erro ao processar arquivo CSV: ' + err.message, 'error');
          }
        };
        reader.readAsText(file);
      };

      const exportJsonBackup = () => {
        if (!StorageService) return;
        const backupData = StorageService.exportBackup(games.value, settings.value, userProfile.value, playingCategories.value, collectionGames.value);
        const today = new Date().toISOString().split('T')[0];
        StorageService.triggerDownload(backupData, `backup_nota11_completo_${today}.json`, 'application/json');
        const colCount = (collectionGames.value || []).length;
        const summary = colCount > 0
          ? `${games.value.length} jogos + ${colCount} na Coleção`
          : `${games.value.length} jogos`;
        showToast(`Backup JSON completo exportado (${summary})!`, 'success');
      };

      const handleJsonUpload = (event) => {
        if (isPublicViewMode.value) return;
        const file = event.target.files[0];
        if (!file || !StorageService) return;

        const reader = new FileReader();
        reader.onload = (e) => {
          try {
            const content = e.target.result;
            const parsed = StorageService.parseJsonBackup(content);

            if (parsed && Array.isArray(parsed.games)) {
              games.value = parsed.games.map(g => {
                const pt = parsePlaytimeInput(g.playtime || g.playtimeHours || 0);
                const condition = StorageService.normalizeCompletionCondition(g.completionCondition, Boolean(g.isPlatinum));
                const isZerado = g.status === 'Zerado';
                const year = isZerado ? StorageService.extractCompletionYear(g.completionDate, g.completionYear) : null;
                return {
                  ...g,
                  status: g.status || 'Zerado',
                  rating: isZerado && g.rating !== undefined && g.rating !== null ? Math.max(1, Math.min(11, Number(g.rating))) : null,
                  completionDate: isZerado ? (g.completionDate || null) : null,
                  playtime: pt.str,
                  playtimeHours: pt.hours,
                  genre: g.genre || '',
                  completionYear: year,
                  completionCondition: condition,
                  isHandheld: Boolean(g.isHandheld),
                  isEarlyAccess: Boolean(g.isEarlyAccess),
                  isRecomp: Boolean(g.isRecomp),
                  isReleaseDateOnly: Boolean(g.isReleaseDateOnly),
                  isPlatinum: condition === 'Platinado/Perfeitos',
                  isReplay: Boolean(g.isReplay),
                  isNowPlaying: g.status === 'Jogando' || (isZerado && Boolean(g.isNowPlaying)),
                  priority: g.priority || null,
                  playingCategory: g.playingCategory || null
                };
              });

              if (parsed.profile && typeof parsed.profile === 'object') {
                userProfile.value = { ...userProfile.value, ...parsed.profile };
                StorageService.saveUserProfile(userProfile.value);
                editProfileForm.value = { ...userProfile.value };
              }

              if (parsed.playingCategories && Array.isArray(parsed.playingCategories)) {
                playingCategories.value = parsed.playingCategories;
                StorageService.savePlayingCategories(playingCategories.value);
              }

              if (parsed.settings && typeof parsed.settings === 'object') {
                settings.value = { ...settings.value, ...parsed.settings };
                StorageService.saveSettings(settings.value);
              }

              if (Array.isArray(parsed.collection)) {
                collectionGames.value = parsed.collection;
                StorageService.saveCollection(collectionGames.value);
              }

              StorageService.saveGames(games.value);
              refreshStorageInfo();
              const restoredColCount = Array.isArray(parsed.collection) ? parsed.collection.length : 0;
              const restoredSummary = restoredColCount > 0
                ? `${games.value.length} jogos, ${restoredColCount} na Coleção e perfil`
                : `${games.value.length} jogos e perfil`;
              showToast(`Backup restaurado! ${restoredSummary} carregados.`, 'success');
              isBackupOpen.value = false;
              event.target.value = '';
              refreshLucideIcons();
            } else {
              showToast('Arquivo JSON de backup inválido.', 'error');
            }
          } catch (err) {
            console.error(err);
            showToast('Erro ao restaurar backup: ' + err.message, 'error');
          }
        };
        reader.readAsText(file);
      };

      const restoreSampleData = () => {
        if (isPublicViewMode.value) return;
        games.value = (SAMPLE_GAMES || []).map(g => {
          const pt = parsePlaytimeInput(g.playtime || g.playtimeHours || 0);
          const condition = StorageService.normalizeCompletionCondition(g.completionCondition, Boolean(g.isPlatinum));
          const year = g.status === 'Zerado' ? StorageService.extractCompletionYear(g.completionDate, g.completionYear) : null;
          return {
            ...g,
            playtime: pt.str,
            playtimeHours: pt.hours,
            genre: g.genre || '',
            completionYear: year,
            completionCondition: condition,
            isHandheld: Boolean(g.isHandheld),
            isEarlyAccess: Boolean(g.isEarlyAccess),
            isRecomp: Boolean(g.isRecomp),
            isReleaseDateOnly: Boolean(g.isReleaseDateOnly),
            isPlatinum: condition === 'Platinado/Perfeitos',
            isReplay: Boolean(g.isReplay)
          };
        });
        if (StorageService) {
          StorageService.saveGames(games.value);
        }
        showToast('Dados de demonstração restaurados!', 'success');
        isBackupOpen.value = false;
        nextTick(() => {
          refreshLucideIcons();
          refreshStorageInfo();
        });
      };

      // =======================================================================
      // LIMPEZA TOTAL DA LISTA
      // =======================================================================
      const openClearAllModal = () => {
        if (isPublicViewMode.value) return;
        isClearAllModalOpen.value = true;
        refreshLucideIcons();
      };

      const confirmClearAll = () => {
        if (isPublicViewMode.value) return;
        games.value = [];
        if (StorageService) {
          StorageService.saveGames([]);
        }
        isClearAllModalOpen.value = false;
        showToast('Toda a lista foi apagada. Você pode recomeçar do zero!', 'info');
        refreshLucideIcons();
      };

      // =======================================================================
      // EXCLUSÃO INDIVIDUAL & DETALHES
      // =======================================================================
      const openDeleteConfirm = (game) => {
        if (isPublicViewMode.value) return;
        gameToDelete.value = game;
        isDeleteConfirmOpen.value = true;
        refreshLucideIcons();
      };

      const confirmDelete = () => {
        if (isPublicViewMode.value || !gameToDelete.value) return;
        const title = gameToDelete.value.title;
        games.value = games.value.filter(g => g.id !== gameToDelete.value.id);
        isDeleteConfirmOpen.value = false;
        gameToDelete.value = null;
        showToast(`"${title}" foi removido da lista.`, 'info');
        refreshLucideIcons();
      };

      const openDetail = (game) => {
        if (Date.now() - lastDragEndAt < 160) return;
        detailGame.value = game;
        isDetailOpen.value = true;
        refreshLucideIcons();
      };

      // =======================================================================
      // TOASTS & FEEDBACK
      // =======================================================================
      const showToast = (message, type = 'info') => {
        const id = Date.now() + Math.random();
        toasts.value.push({ id, message, type });
        refreshLucideIcons();
        setTimeout(() => {
          removeToast(id);
        }, 4000);
      };

      const removeToast = (id) => {
        toasts.value = toasts.value.filter(t => t.id !== id);
      };

      // =======================================================================
      // HELPERS VISUAIS & FORMATADORES
      // =======================================================================
      let lucideRafId = null;
      let lucideRetryTimer = null;
      const refreshLucideIcons = (targetEl = null) => {
        if (lucideRafId) {
          cancelAnimationFrame(lucideRafId);
        }
        lucideRafId = requestAnimationFrame(() => {
          try {
            if (window.lucide && typeof window.lucide.createIcons === 'function') {
              if (targetEl && targetEl instanceof Element) {
                window.lucide.createIcons({ root: targetEl });
              } else {
                window.lucide.createIcons();
              }
            } else {
              if (lucideRetryTimer) clearInterval(lucideRetryTimer);
              let attempts = 0;
              lucideRetryTimer = setInterval(() => {
                attempts++;
                if (window.lucide && typeof window.lucide.createIcons === 'function') {
                  clearInterval(lucideRetryTimer);
                  lucideRetryTimer = null;
                  window.lucide.createIcons();
                } else if (attempts > 30) {
                  clearInterval(lucideRetryTimer);
                  lucideRetryTimer = null;
                }
              }, 60);
            }
          } catch (e) {
            console.warn('Lucide icon refresh warning:', e);
          }
        });
      };

      const formatDate = (dateStr) => {
        if (!dateStr) return '-';
        try {
          const parts = dateStr.split('-');
          if (parts.length === 3) {
            return `${parts[2]}/${parts[1]}/${parts[0]}`;
          }
          const d = new Date(dateStr);
          if (isNaN(d.getTime())) return dateStr;
          return d.toLocaleDateString('pt-BR');
        } catch (e) {
          return dateStr;
        }
      };

      const formatPlaytime = (game) => {
        if (!game) return '00:00:00';
        if (game.playtime) return game.playtime;
        if (game.playtimeHours !== undefined) {
          const pt = parsePlaytimeInput(game.playtimeHours);
          return pt.str;
        }
        return '00:00:00';
      };

      const hasPlaytime = (game) => {
        if (!game) return false;
        if (game.playtimeHours !== undefined && Number(game.playtimeHours) > 0) return true;
        if (game.playtime) {
          const pt = parsePlaytimeInput(game.playtime);
          return Boolean(pt && pt.hours > 0);
        }
        return false;
      };

      const isPcPlatform = (platform) => {
        if (!platform) return false;
        const p = String(platform).trim().toLowerCase();
        if (p.includes('switch') || p.includes('nintendo') || p.includes('playstation') || 
            p.includes('ps1') || p.includes('ps2') || p.includes('ps3') || p.includes('ps4') || p.includes('ps5') || 
            p.includes('psp') || p.includes('vita') || p.includes('xbox') || p.includes('sega') || 
            p.includes('atari') || p.includes('android') || p.includes('ios') || p.includes('snes') || 
            p.includes('nes') || p.includes('gba') || p.includes('gbc') || p.includes('game boy') || 
            p.includes('gamecube') || p.includes('dreamcast') || p.includes('genesis') || p.includes('megadrive')) {
          return false;
        }
        return p === 'pc' || p.startsWith('pc ') || p.startsWith('pc/') || p.startsWith('pc(') || p.startsWith('pc -') ||
               p.includes('steam deck') || p.includes('rog ally') || p.includes('computador') ||
               p.includes('windows') || p.includes('steam') || p.includes('linux') || p.includes('mac') || p.includes('portátil');
      };

      const isGameHandheld = (game) => {
        if (!game) return false;
        const plat = String(game.platform || '').toLowerCase();
        if (plat.includes('steam deck') || plat.includes('rog ally') || plat.includes('portátil')) return true;
        if (!game.isHandheld) return false;
        return isPcPlatform(game.platform);
      };

      const getRatingBadgeClass = (rating) => {
        if (rating === null || rating === undefined || rating === '') {
          return 'bg-slate-800 text-slate-400 border-slate-700';
        }
        const r = Math.round(Number(rating));
        if (r === 11) return 'rating-badge-11';
        if (r === 10) return 'bg-emerald-900/90 text-emerald-200 border-emerald-400/80 shadow-sm shadow-emerald-500/20';
        if (r === 9) return 'bg-emerald-950/90 text-emerald-300 border-emerald-500/70';
        if (r === 8) return 'bg-green-950/90 text-green-300 border-green-600/70';
        if (r === 7) return 'bg-lime-950/90 text-lime-300 border-lime-600/70';
        if (r === 6) return 'bg-yellow-950/90 text-yellow-300 border-yellow-600/70';
        if (r === 5) return 'bg-amber-950/90 text-amber-300 border-amber-600/70';
        if (r === 4) return 'bg-orange-950/90 text-orange-300 border-orange-600/70';
        if (r === 3) return 'bg-rose-950/90 text-rose-300 border-rose-600/70';
        if (r === 2) return 'bg-red-900/90 text-red-300 border-red-600/70';
        if (r <= 1) return 'bg-red-950/95 text-red-400 border-red-700/70';
        return 'bg-slate-800 text-slate-300 border-slate-700';
      };

      const getRatingBtnClass = (score, currentRating) => {
        if (currentRating !== score) {
          return 'bg-slate-900/90 text-slate-400 hover:text-white hover:bg-slate-800 border border-slate-800';
        }
        if (score === 11) return 'rating-btn-11 ring-2 ring-amber-300 font-black';
        if (score === 10) return 'bg-emerald-600 text-white font-bold ring-2 ring-emerald-400 shadow-sm shadow-emerald-500/30';
        if (score === 9) return 'bg-emerald-600 text-white font-bold ring-2 ring-emerald-400';
        if (score === 8) return 'bg-green-600 text-white font-bold ring-2 ring-green-400';
        if (score === 7) return 'bg-lime-600 text-white font-bold ring-2 ring-lime-400';
        if (score === 6) return 'bg-yellow-600 text-white font-bold ring-2 ring-yellow-400';
        if (score === 5) return 'bg-amber-600 text-white font-bold ring-2 ring-amber-400';
        if (score === 4) return 'bg-orange-600 text-white font-bold ring-2 ring-orange-400';
        if (score === 3) return 'bg-rose-600 text-white font-bold ring-2 ring-rose-400';
        if (score === 2) return 'bg-red-600 text-white font-bold ring-2 ring-red-400';
        return 'bg-red-700 text-white font-bold ring-2 ring-red-500';
      };

      const getPlatformBadgeColor = (platform) => {
        if (!platform) return 'badge-platform-default';
        const p = platform.toLowerCase().trim();

        // 1. PC & Portáteis PC
        if (p.includes('steam deck') || p.includes('deck')) {
          return 'badge-platform-steam-deck';
        }
        if (p.includes('rog ally') || p.includes('ally') || p.includes('legion go') || p.includes('claw')) {
          return 'badge-platform-rog-ally';
        }
        if (p.includes('mac') || p.includes('apple') || p.includes('silicon') || p.includes('macos')) {
          return 'badge-platform-mac';
        }
        if (p.includes('linux') || p.includes('ubuntu') || p.includes('steam os') || p.includes('steamos')) {
          return 'badge-platform-linux';
        }
        if (p.includes('pc') || p.includes('computador') || p.includes('steam') || p.includes('windows') || p.includes('gog') || p.includes('epic') || p.includes('battlenet') || p.includes('ea app') || p.includes('ubisoft')) {
          return 'badge-platform-pc';
        }

        // 2. PlayStation Family (Cores e identidades exclusivas por geração)
        if (p.includes('playstation 5') || p.includes('ps5') || p.includes('ps 5')) {
          return 'badge-platform-ps5';
        }
        if (p.includes('playstation 4') || p.includes('ps4') || p.includes('ps 4')) {
          return 'badge-platform-ps4';
        }
        if (p.includes('playstation 3') || p.includes('ps3') || p.includes('ps 3')) {
          return 'badge-platform-ps3';
        }
        if (p.includes('playstation 2') || p.includes('ps2') || p.includes('ps 2')) {
          return 'badge-platform-ps2';
        }
        if (p.includes('playstation 1') || p.includes('ps1') || p.includes('ps 1') || p.includes('psx') || p.includes('psone')) {
          return 'badge-platform-ps1';
        }
        if (p.includes('vita') || p.includes('psvita') || p.includes('ps vita') || p.includes('psp') || p.includes('portable')) {
          return 'badge-platform-ps-handheld';
        }
        if (p.includes('playstation') || p.includes('sony') || p.includes('psn')) {
          return 'badge-platform-playstation';
        }

        // 3. Xbox Family (Identidades Xbox clássicas e modernas)
        if (p.includes('xbox series') || p.includes('series x') || p.includes('series s') || p.includes('xsx') || p.includes('xss')) {
          return 'badge-platform-xbox-series';
        }
        if (p.includes('xbox one') || p.includes('xone')) {
          return 'badge-platform-xbox-one';
        }
        if (p.includes('xbox 360') || p.includes('x360')) {
          return 'badge-platform-xbox-360';
        }
        if (p.includes('xbox clássico') || p.includes('xbox classic') || p.includes('original xbox')) {
          return 'badge-platform-xbox-classic';
        }
        if (p.includes('xbox') || p.includes('microsoft')) {
          return 'badge-platform-xbox';
        }

        // 4. Nintendo Family (Cores e estilos representativos de cada era)
        if (p.includes('switch 2') || p.includes('switch2')) {
          return 'badge-platform-switch-2';
        }
        if (p.includes('switch') || p.includes('ns')) {
          return 'badge-platform-switch';
        }
        if (p.includes('wii u') || p.includes('wiiu') || p.includes('wii')) {
          return 'badge-platform-wii';
        }
        if (p.includes('gamecube') || p.includes('game cube') || p.includes('cube') || p.includes('ngc')) {
          return 'badge-platform-gamecube';
        }
        if (p.includes('nintendo 64') || p.includes('n64')) {
          return 'badge-platform-n64';
        }
        if (p.includes('super nintendo') || p.includes('snes') || p.includes('super famicom')) {
          return 'badge-platform-snes';
        }
        if (p.includes('nes') || p.includes('famicom') || p.includes('nintendo entertainment system')) {
          return 'badge-platform-nes';
        }
        if (p.includes('3ds') || p.includes('2ds') || p.includes('ds') || p.includes('dual screen') || p.includes('dsi')) {
          return 'badge-platform-ds';
        }
        if (p.includes('game boy advance') || p.includes('gba')) {
          return 'badge-platform-gba';
        }
        if (p.includes('game boy color') || p.includes('gbc')) {
          return 'badge-platform-gbc';
        }
        if (p.includes('game boy') || p.includes('dmg') || p.includes('gameboy')) {
          return 'badge-platform-gb';
        }
        if (p.includes('nintendo')) {
          return 'badge-platform-nintendo';
        }

        // 5. Sega Family
        if (p.includes('dreamcast') || p.includes('dc')) {
          return 'badge-platform-dreamcast';
        }
        if (p.includes('saturn') || p.includes('sega saturn')) {
          return 'badge-platform-saturn';
        }
        if (p.includes('mega drive') || p.includes('genesis') || p.includes('megadrive') || p.includes('sega genesis')) {
          return 'badge-platform-megadrive';
        }
        if (p.includes('master system') || p.includes('sega master')) {
          return 'badge-platform-mastersystem';
        }
        if (p.includes('game gear') || p.includes('gamegear')) {
          return 'badge-platform-gamegear';
        }
        if (p.includes('sega')) {
          return 'badge-platform-sega';
        }

        // 6. Retro, Arcade, Mobile, VR & Emulação
        if (p.includes('neo geo') || p.includes('neogeo') || p.includes('arcade') || p.includes('fliperama') || p.includes('mame') || p.includes('cps')) {
          return 'badge-platform-arcade';
        }
        if (p.includes('atari')) {
          return 'badge-platform-atari';
        }
        if (p.includes('coleco') || p.includes('intellivision') || p.includes('odyssey') || p.includes('magnavox')) {
          return 'badge-platform-vintage';
        }
        if (p.includes('android')) {
          return 'badge-platform-android';
        }
        if (p.includes('ios') || p.includes('iphone') || p.includes('ipad') || p.includes('apple mobile')) {
          return 'badge-platform-ios';
        }
        if (p.includes('emulador') || p.includes('retroarch') || p.includes('emulação') || p.includes('emulator')) {
          return 'badge-platform-emulator';
        }
        if (p.includes('vr') || p.includes('quest') || p.includes('oculus') || p.includes('virtual reality') || p.includes('psvr')) {
          return 'badge-platform-vr';
        }

        return 'badge-platform-default';
      };

      const getConditionBadgeClass = (condition) => {
        switch (condition) {
          case 'Platinado/Perfeitos':
            return 'bg-amber-500/20 text-amber-300 border-amber-500/50';
          case 'Condição Padrão':
            return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50';
          case 'Condição Reduzida':
            return 'bg-orange-500/20 text-orange-300 border-orange-500/50';
          case 'Jogo sem fim':
            return 'bg-purple-500/20 text-purple-300 border-purple-500/50';
          default:
            return 'bg-slate-700/50 text-slate-300 border-slate-600/50';
        }
      };

      const getConditionIcon = (condition) => {
        switch (condition) {
          case 'Platinado/Perfeitos':
            return 'trophy';
          case 'Condição Padrão':
            return 'check-circle-2';
          case 'Condição Reduzida':
            return 'fast-forward';
          case 'Jogo sem fim':
            return 'infinity';
          default:
            return 'check';
        }
      };

      const getPlatformIcon = (platform) => {
        if (!platform) return 'gamepad-2';
        const p = platform.toLowerCase().trim();

        // 1. PC & Portáteis PC
        if (p.includes('steam deck') || p.includes('deck') || p.includes('rog ally') || p.includes('ally') || p.includes('legion go') || p.includes('claw')) {
          return 'gamepad-2';
        }
        if (p.includes('mac') || p.includes('apple') || p.includes('silicon') || p.includes('macos')) {
          return 'laptop';
        }
        if (p.includes('linux') || p.includes('ubuntu') || p.includes('steam os')) {
          return 'terminal';
        }
        if (p.includes('pc') || p.includes('computador') || p.includes('steam') || p.includes('windows') || p.includes('gog') || p.includes('epic') || p.includes('battlenet') || p.includes('ea app') || p.includes('ubisoft')) {
          return 'monitor';
        }

        // 2. PlayStation Family (Consoles e Portáteis Sony)
        if (p.includes('playstation 5') || p.includes('ps5') || p.includes('ps 5') || p.includes('playstation 4') || p.includes('ps4') || p.includes('ps 4')) {
          return 'tv';
        }
        if (p.includes('playstation 3') || p.includes('ps3') || p.includes('playstation 2') || p.includes('ps2') || p.includes('playstation 1') || p.includes('ps1') || p.includes('psx') || p.includes('psone')) {
          return 'disc';
        }
        if (p.includes('vita') || p.includes('psvita') || p.includes('ps vita') || p.includes('psp') || p.includes('portable')) {
          return 'gamepad-2';
        }
        if (p.includes('playstation') || p.includes('sony')) {
          return 'tv';
        }

        // 3. Xbox Family (Consoles Microsoft)
        if (p.includes('xbox series') || p.includes('series x') || p.includes('series s') || p.includes('xbox one') || p.includes('xbox clássico') || p.includes('xbox classic') || p.includes('original xbox')) {
          return 'box';
        }
        if (p.includes('xbox 360')) {
          return 'disc';
        }
        if (p.includes('xbox') || p.includes('microsoft')) {
          return 'box';
        }

        // 4. Nintendo Family
        if (p.includes('switch') || p.includes('ns')) {
          return 'gamepad-2';
        }
        if (p.includes('wii u') || p.includes('wii')) {
          return 'disc';
        }
        if (p.includes('gamecube') || p.includes('game cube') || p.includes('cube')) {
          return 'box';
        }
        if (p.includes('nintendo 64') || p.includes('n64')) {
          return 'joystick';
        }
        if (p.includes('super nintendo') || p.includes('snes') || p.includes('super famicom') || p.includes('nes') || p.includes('famicom') || p.includes('nintendo entertainment system')) {
          return 'gamepad';
        }
        if (p.includes('3ds') || p.includes('2ds') || p.includes('ds') || p.includes('dual screen') || p.includes('dsi')) {
          return 'tablet-smartphone';
        }
        if (p.includes('game boy advance') || p.includes('gba') || p.includes('game boy color') || p.includes('gbc') || p.includes('game boy') || p.includes('dmg')) {
          return 'gamepad';
        }
        if (p.includes('nintendo')) {
          return 'gamepad-2';
        }

        // 5. Sega Family
        if (p.includes('dreamcast') || p.includes('saturn')) {
          return 'disc';
        }
        if (p.includes('mega drive') || p.includes('genesis') || p.includes('master system') || p.includes('game gear') || p.includes('sega')) {
          return 'gamepad';
        }

        // 6. Retro, Arcade, Mobile, VR & Emulação
        if (p.includes('neo geo') || p.includes('arcade') || p.includes('fliperama') || p.includes('mame') || p.includes('cps') || p.includes('atari') || p.includes('coleco') || p.includes('intellivision') || p.includes('odyssey')) {
          return 'joystick';
        }
        if (p.includes('android') || p.includes('ios') || p.includes('iphone') || p.includes('ipad') || p.includes('mobile') || p.includes('celular') || p.includes('smartphone')) {
          return 'smartphone';
        }
        if (p.includes('emulador') || p.includes('retroarch') || p.includes('emulação') || p.includes('emulator')) {
          return 'cpu';
        }
        if (p.includes('vr') || p.includes('quest') || p.includes('oculus') || p.includes('virtual reality') || p.includes('psvr')) {
          return 'glasses';
        }

        return 'gamepad-2';
      };

      const PLATFORM_ICONS_MAP = {
        'PC - Computador': 'icones/computador.png',
        'PC - Steam Deck': 'icones/Steam Deck.png',
        'PC - Rog Ally': 'icones/rog ally asus.png',
        'Mac / Apple Silicon': 'icones/mac.png',
        'Linux': 'icones/linux.png',
        'PC': 'icones/computador.png',

        'PlayStation 5': 'icones/ps5.png',
        'Xbox Series X/S': 'icones/xbox series.png',
        'Nintendo Switch': 'icones/nintendo switch.png',
        'Nintendo Switch 2': 'icones/nintendo switch.png',

        'PlayStation 4': 'icones/ps4.png',
        'Xbox One': 'icones/xbox one.png',
        'Nintendo Wii U': 'icones/nintendo wiiu.png',
        'Nintendo 3DS / 2DS': 'icones/n3ds.png',
        'Nintendo 3DS': 'icones/n3ds.png',
        'PlayStation Vita': 'icones/psvita.png',

        'PlayStation 3': 'icones/ps3.png',
        'Xbox 360': 'icones/xbox360.png',
        'Nintendo Wii': 'icones/nintendo wii.png',
        'Nintendo DS': 'icones/nintendo ds.png',
        'PlayStation Portable (PSP)': 'icones/psp.png',
        'PSP': 'icones/psp.png',

        'PlayStation 2 (PS2)': 'icones/ps2.png',
        'Nintendo GameCube': 'icones/gamecube.png',
        'Sega Dreamcast': 'icones/dreamcast.png',
        'Game Boy Advance (GBA)': 'icones/gba.png',

        'PlayStation 1 (PS1)': 'icones/ps1.png',
        'Nintendo 64 (N64)': 'icones/nintendo 64.png',
        'Sega Saturn': 'icones/sega saturn.png',
        'Game Boy Color (GBC)': 'icones/gameboy color.png',

        'Super Nintendo (SNES)': 'icones/super nintendo.png',
        'Sega Mega Drive / Genesis': 'icones/sega mega drive.png',
        'Neo Geo AES/CD': 'icones/neogeo.png',

        'Nintendo Entertainment System (NES / Famicom)': 'icones/NES.png',
        'Sega Master System': 'icones/Sega master system.png',
        'Atari 7800': 'icones/atari.png',

        'Atari 2600': 'icones/atari.png',
        'Atari 5200': 'icones/atari.png',

        'Android': 'icones/android.png',
        'iOS (iPhone / iPad)': 'icones/ios.png'
      };

      const getPlatformCustomIcon = (platform) => {
        if (!platform) return null;
        const trimmed = String(platform).trim();
        if (PLATFORM_ICONS_MAP[trimmed]) {
          return encodeURI(PLATFORM_ICONS_MAP[trimmed]);
        }

        const p = trimmed.toLowerCase();

        // Atari (All Atari systems use atari.png)
        if (p.includes('atari')) return encodeURI('icones/atari.png');

        // PC & Portáteis PC
        if (p.includes('steam deck') || p === 'deck') return encodeURI('icones/Steam Deck.png');
        if (p.includes('rog ally') || p === 'ally') return encodeURI('icones/rog ally asus.png');
        if (p.includes('mac') || p.includes('apple silicon') || p.includes('macos')) return encodeURI('icones/mac.png');
        if (p.includes('linux') || p.includes('ubuntu')) return encodeURI('icones/linux.png');
        if (p === 'pc' || p.includes('computador') || p.includes('windows')) return encodeURI('icones/computador.png');

        // PlayStation
        if (p.includes('ps5') || p.includes('playstation 5')) return encodeURI('icones/ps5.png');
        if (p.includes('ps4') || p.includes('playstation 4')) return encodeURI('icones/ps4.png');
        if (p.includes('ps3') || p.includes('playstation 3')) return encodeURI('icones/ps3.png');
        if (p.includes('ps2') || p.includes('playstation 2')) return encodeURI('icones/ps2.png');
        if (p.includes('ps1') || p.includes('playstation 1') || p.includes('psx') || p.includes('psone')) return encodeURI('icones/ps1.png');
        if (p.includes('vita') || p.includes('psvita')) return encodeURI('icones/psvita.png');
        if (p.includes('psp') || p.includes('playstation portable')) return encodeURI('icones/psp.png');

        // Xbox
        if (p.includes('series x') || p.includes('series s') || p.includes('xbox series') || p.includes('xsx') || p.includes('xss')) return encodeURI('icones/xbox series.png');
        if (p.includes('xbox one') || p.includes('xone')) return encodeURI('icones/xbox one.png');
        if (p.includes('xbox 360') || p.includes('x360')) return encodeURI('icones/xbox360.png');

        // Nintendo
        if (p.includes('switch')) return encodeURI('icones/nintendo switch.png');
        if (p.includes('wii u') || p.includes('wiiu')) return encodeURI('icones/nintendo wiiu.png');
        if (p.includes('wii') && !p.includes('wii u') && !p.includes('wiiu')) return encodeURI('icones/nintendo wii.png');
        if (p.includes('3ds') || p.includes('2ds')) return encodeURI('icones/n3ds.png');
        if (p.includes('gamecube') || p.includes('cube')) return encodeURI('icones/gamecube.png');
        if (p.includes('nintendo 64') || p.includes('n64')) return encodeURI('icones/nintendo 64.png');
        if (p.includes('super nintendo') || p.includes('snes') || p.includes('super famicom')) return encodeURI('icones/super nintendo.png');
        if (p.includes('nes') || p.includes('famicom') || p.includes('nintendo entertainment system')) return encodeURI('icones/NES.png');
        if (p.includes('advance') || p.includes('gba')) return encodeURI('icones/gba.png');
        if (p.includes('color') || p.includes('gbc')) return encodeURI('icones/gameboy color.png');
        if (p.includes('ds') && !p.includes('3ds') && !p.includes('2ds')) return encodeURI('icones/nintendo ds.png');

        // Sega
        if (p.includes('dreamcast')) return encodeURI('icones/dreamcast.png');
        if (p.includes('saturn')) return encodeURI('icones/sega saturn.png');
        if (p.includes('mega drive') || p.includes('genesis') || p.includes('megadrive')) return encodeURI('icones/sega mega drive.png');
        if (p.includes('master system')) return encodeURI('icones/Sega master system.png');

        // Neo Geo
        if (p.includes('neo geo') || p.includes('neogeo')) return encodeURI('icones/neogeo.png');

        // Smartphones
        if (p.includes('android')) return encodeURI('icones/android.png');
        if (p.includes('ios') || p.includes('iphone') || p.includes('ipad')) return encodeURI('icones/ios.png');

        return null;
      };

      const getPlayingCategoryIcon = (catIdOrName) => {
        if (!catIdOrName) return 'layers';
        const cat = playingCategories.value.find(c => c.id === catIdOrName || c.name.toLowerCase() === catIdOrName.toLowerCase());
        return (cat && cat.icon) ? cat.icon : 'layers';
      };

      const isGameReleaseDateOnly = (game) => {
        if (!game) return false;
        if (game.status !== 'Zerado') return false;
        return Boolean(game.isReleaseDateOnly);
      };

      const isGameYearOnly = (game) => {
        if (!game) return false;
        if (game.status !== 'Zerado') return false;
        return !game.isReleaseDateOnly && !game.completionDate && Boolean(game.completionYear);
      };

      const hasExactCompletionDate = (game) => {
        if (!game) return false;
        if (game.status !== 'Zerado') return false;
        return !game.isReleaseDateOnly && Boolean(game.completionDate);
      };

      const setFormDateMode = (form, mode) => {
        if (!form) return;
        form.dateMode = mode;
        const currentYear = new Date().getFullYear();
        if (mode === 'exact') {
          form.isReleaseDateOnly = false;
          if (!form.completionDate) {
            const y = form.completionYear || currentYear;
            const now = new Date();
            const todayStr = now.toISOString().split('T')[0];
            if (Number(y) === currentYear) {
              form.completionDate = todayStr;
            } else {
              form.completionDate = `${y}-01-01`;
            }
          }
          if (StorageService) {
            const y = StorageService.extractCompletionYear(form.completionDate);
            if (y) form.completionYear = y;
          }
        } else if (mode === 'yearOnly') {
          form.isReleaseDateOnly = false;
          form.completionDate = '';
          if (!form.completionYear) {
            form.completionYear = currentYear;
          }
        } else if (mode === 'releaseOnly') {
          form.isReleaseDateOnly = true;
          form.completionDate = '';
          if (form.releaseYear) {
            form.completionYear = form.releaseYear;
          } else if (!form.completionYear) {
            form.completionYear = currentYear;
          }
        }
        nextTick(() => refreshLucideIcons());
      };

      const onToggleReleaseDateOnly = (form) => {
        if (!form) return;
        if (form.isReleaseDateOnly) {
          setFormDateMode(form, 'releaseOnly');
        } else {
          setFormDateMode(form, 'exact');
        }
      };

      const setGameUnknownDate = (form) => {
        if (!form) return;
        setFormDateMode(form, 'yearOnly');
      };

      const onCompletionDateChange = (form) => {
        if (!form) return;
        if (form.completionDate) {
          form.dateMode = 'exact';
          form.isReleaseDateOnly = false;
          if (StorageService) {
            const y = StorageService.extractCompletionYear(form.completionDate);
            if (y) form.completionYear = y;
          }
        }
      };

      const handleImageError = (e, game) => {
        if (game && game.fallbackCoverUrl && e.target.src !== game.fallbackCoverUrl) {
          e.target.src = game.fallbackCoverUrl;
          return;
        }
        e.target.onerror = null;
        if (PlaceholderGenerator) {
          e.target.src = PlaceholderGenerator.generate(game?.title || 'Jogo', game?.platform || 'PC');
        }
      };

      // =======================================================================
      // MÉTODOS DE PÁGINA DE PERFIL & GESTÃO
      // =======================================================================
      const openProfileModal = () => {
        setActivePage('profile');
      };

      const openEditProfileModal = () => {
        if (isPublicViewMode.value) return;
        editProfileForm.value = {
          name: userProfile.value.name || '',
          nickname: userProfile.value.nickname || '',
          avatarUrl: userProfile.value.avatarUrl || '',
          bannerUrl: userProfile.value.bannerUrl || '',
          bannerPositionY: userProfile.value.bannerPositionY ?? 50,
          bio: userProfile.value.bio || '',
          favoritePlatform: userProfile.value.favoritePlatform || 'PC - Computador',
          favoriteGenre: userProfile.value.favoriteGenre || '',
          socialTwitter: userProfile.value.socialTwitter || '',
          socialInstagram: userProfile.value.socialInstagram || '',
          socialWebsite: userProfile.value.socialWebsite || '',
          socialSteam: userProfile.value.socialSteam || '',
          socialTwitch: userProfile.value.socialTwitch || '',
          socialDiscord: userProfile.value.socialDiscord || '',
          socialYoutube: userProfile.value.socialYoutube || '',
          autoShareActivity: userProfile.value.autoShareActivity !== false
        };
        isEditProfileOpen.value = true;
        refreshLucideIcons();
      };

      const saveProfile = async () => {
        if (isPublicViewMode.value) return;
        userProfile.value = {
          ...userProfile.value,
          ...editProfileForm.value,
          autoShareActivity: editProfileForm.value.autoShareActivity !== false
        };
        if (StorageService) {
          StorageService.saveUserProfile(userProfile.value);
        }
        isEditProfileOpen.value = false;
        refreshStorageInfo();
        showToast('Perfil atualizado com sucesso!', 'success');
        refreshLucideIcons();

        if (cloudUser.value && window.SupabaseService) {
          try {
            await Promise.allSettled([
              syncToCloud(false),
              syncSocialProfileQuietly({ allowEmptyAvatar: true })
            ]);
          } catch (e) {
            console.warn('Falha no upload do perfil:', e);
          }
        }
      };

      const toggleAutoShareActivityDirect = async () => {
        if (isPublicViewMode.value) return;
        const nextVal = !(userProfile.value.autoShareActivity !== false);
        userProfile.value = {
          ...userProfile.value,
          autoShareActivity: nextVal
        };
        if (StorageService) {
          StorageService.saveUserProfile(userProfile.value);
        }
        showToast(
          nextVal
            ? 'Compartilhamento automático na Atividade ativado (Zerados, Jogando e Backlog).'
            : 'Compartilhamento automático na Atividade desativado.',
          'info'
        );
        if (cloudUser.value && window.SupabaseService) {
          try {
            await syncToCloud(false);
            syncSocialProfileQuietly();
          } catch (e) {}
        }
      };

      // =======================================================================
      // NICHOS CUSTOMIZÁVEIS DA PÁGINA DE PERFIL (TOP 5, CONSOLES, MEU SETUP)
      // =======================================================================
      
      // 1. MEU TOP 5 (Jogos da Vida • Escolhidos entre os Nota 11)
      const top5SelectedIds = ref([]);
      const top5SearchQuery = ref('');

      const filteredMasterpieceGamesForTop5 = computed(() => {
        const list = games.value.filter(g => Number(g.rating) === 11);
        const q = top5SearchQuery.value.trim().toLowerCase();
        if (!q) return list;
        return list.filter(g => (g.title || '').toLowerCase().includes(q) || (g.platform || '').toLowerCase().includes(q));
      });

      const top5SelectedGames = computed(() => {
        return top5SelectedIds.value.map(id => games.value.find(g => String(g.id) === String(id))).filter(Boolean);
      });

      const profileTop5Games = computed(() => {
        const ids = Array.isArray(userProfile.value?.top5GameIds) ? userProfile.value.top5GameIds : [];
        const snapshots = Array.isArray(userProfile.value?.top5Games) ? userProfile.value.top5Games : [];

        if (ids.length > 0) {
          const resolved = ids.map(id => {
            const found = games.value.find(g => String(g.id) === String(id) || (g.title && String(g.title).toLowerCase() === String(id).toLowerCase()));
            if (found) return found;
            const snap = snapshots.find(s => s && (String(s.id) === String(id) || (s.title && String(s.title).toLowerCase() === String(id).toLowerCase())));
            if (snap) return snap;
            return null;
          }).filter(Boolean);

          if (resolved.length > 0) return resolved;
        }

        if (snapshots.length > 0) {
          return snapshots.map(item => {
            if (typeof item === 'string') {
              return games.value.find(g => String(g.id) === String(item) || g.title === item) || { id: item, title: item, coverUrl: '' };
            }
            return item;
          }).filter(Boolean);
        }

        return [];
      });

      const openTop5Modal = () => {
        if (isPublicViewMode.value) return;
        top5SelectedIds.value = [...(userProfile.value.top5GameIds || [])];
        top5SearchQuery.value = '';
        isTop5ModalOpen.value = true;
        nextTick(() => refreshLucideIcons());
      };

      const closeTop5Modal = () => {
        isTop5ModalOpen.value = false;
      };

      const toggleTop5Game = (gameId) => {
        if (!gameId) return;
        const idx = top5SelectedIds.value.indexOf(gameId);
        if (idx !== -1) {
          top5SelectedIds.value.splice(idx, 1);
        } else {
          if (top5SelectedIds.value.length >= 5) {
            showToast('Você já selecionou 5 jogos para o Top 5. Remova um para adicionar outro.', 'warning');
            return;
          }
          top5SelectedIds.value.push(gameId);
        }
        nextTick(() => refreshLucideIcons());
      };

      const isTop5GameSelected = (gameId) => {
        return top5SelectedIds.value.includes(gameId);
      };

      const getTop5GameRank = (gameId) => {
        const idx = top5SelectedIds.value.indexOf(gameId);
        return idx !== -1 ? idx + 1 : null;
      };

      const moveTop5Game = (index, direction) => {
        const target = index + direction;
        if (target < 0 || target >= top5SelectedIds.value.length) return;
        const temp = top5SelectedIds.value[index];
        top5SelectedIds.value[index] = top5SelectedIds.value[target];
        top5SelectedIds.value[target] = temp;
        nextTick(() => refreshLucideIcons());
      };

      const removeTop5Game = (index) => {
        top5SelectedIds.value.splice(index, 1);
        nextTick(() => refreshLucideIcons());
      };

      const saveTop5Modal = async () => {
        if (isPublicViewMode.value) return;
        userProfile.value.top5GameIds = [...top5SelectedIds.value];
        const snapshots = top5SelectedIds.value.map(id => games.value.find(g => String(g.id) === String(id))).filter(Boolean).map(g => ({
          id: g.id,
          title: g.title,
          coverUrl: g.coverUrl,
          platform: g.platform,
          rating: g.rating,
          completionYear: g.completionYear
        }));
        userProfile.value.top5Games = snapshots;
        if (StorageService) {
          StorageService.saveUserProfile(userProfile.value);
        }
        isTop5ModalOpen.value = false;
        showToast('Top 5 de jogos da vida atualizado com sucesso!', 'success');
        refreshLucideIcons();

        if (cloudUser.value && window.SupabaseService) {
          try {
            await syncToCloud(false);
          } catch (e) {
            console.warn('Falha no upload do Top 5:', e);
          }
        }
      };

      // 2. MEUS CONSOLES (Plataformas e Videogames que Possui) - Idêntico ao Meu Setup
      const consolesFormText = ref('');

      const openConsolesModal = () => {
        if (isPublicViewMode.value) return;
        if (typeof userProfile.value.myConsoles === 'string') {
          consolesFormText.value = userProfile.value.myConsoles;
        } else if (Array.isArray(userProfile.value.myConsoles)) {
          consolesFormText.value = userProfile.value.myConsoles.join('\n');
        } else {
          consolesFormText.value = '';
        }
        isConsolesModalOpen.value = true;
        nextTick(() => refreshLucideIcons());
      };

      const closeConsolesModal = () => {
        isConsolesModalOpen.value = false;
      };

      const fillConsolesTemplate = () => {
        const template = 
`PlayStation: PlayStation 5
Nintendo: Nintendo Switch OLED
Xbox: Xbox Series X
Portátil: Steam Deck
Retrô: Super Nintendo
Acessórios: DualSense Edge, Pro Controller`;
        if (!consolesFormText.value || confirm('Preencher com o modelo padrão de consoles?')) {
          consolesFormText.value = template;
        }
      };

      const saveConsolesModal = async () => {
        if (isPublicViewMode.value) return;
        userProfile.value.myConsoles = consolesFormText.value.trim();
        if (StorageService) {
          StorageService.saveUserProfile(userProfile.value);
        }
        isConsolesModalOpen.value = false;
        showToast('Lista de consoles atualizada com sucesso!', 'success');
        refreshLucideIcons();

        if (cloudUser.value && window.SupabaseService) {
          try {
            await syncToCloud(false);
          } catch (e) {
            console.warn('Falha no upload de consoles:', e);
          }
        }
      };

      const formattedConsoleLines = computed(() => {
        let text = '';
        if (typeof userProfile.value?.myConsoles === 'string') {
          text = userProfile.value.myConsoles.trim();
        } else if (Array.isArray(userProfile.value?.myConsoles)) {
          text = userProfile.value.myConsoles.join('\n');
        }
        if (!text) return [];
        return text.split('\n').map(l => l.trim()).filter(Boolean).map(line => {
          const colonIdx = line.indexOf(':');
          if (colonIdx > 0 && colonIdx < 35) {
            return {
              label: line.substring(0, colonIdx).trim(),
              value: line.substring(colonIdx + 1).trim()
            };
          }
          return {
            label: null,
            value: line
          };
        });
      });

      // 3. MEU PC / MEU SETUP
      const setupFormText = ref('');

      const openSetupModal = () => {
        if (isPublicViewMode.value) return;
        setupFormText.value = userProfile.value.mySetup || '';
        isSetupModalOpen.value = true;
        nextTick(() => refreshLucideIcons());
      };

      const closeSetupModal = () => {
        isSetupModalOpen.value = false;
      };

      const fillSetupTemplate = () => {
        const template = 
`Processador (CPU): 
Placa de Vídeo (GPU): 
Memória RAM: 
Placa-Mãe: 
Armazenamento (SSD/HD): 
Fonte de Alimentação: 
Gabinete & Refrigeração: 
Monitor Principal: 
Teclado & Mouse: 
Headset / Áudio: `;
        if (!setupFormText.value || confirm('Preencher com o modelo padrão de hardware?')) {
          setupFormText.value = template;
        }
      };

      const saveSetupModal = async () => {
        if (isPublicViewMode.value) return;
        userProfile.value.mySetup = setupFormText.value.trim();
        if (StorageService) {
          StorageService.saveUserProfile(userProfile.value);
        }
        isSetupModalOpen.value = false;
        showToast('Configuração do PC atualizada com sucesso!', 'success');
        refreshLucideIcons();

        if (cloudUser.value && window.SupabaseService) {
          try {
            await syncToCloud(false);
          } catch (e) {
            console.warn('Falha no upload do setup:', e);
          }
        }
      };

      const formattedSetupLines = computed(() => {
        const text = (userProfile.value?.mySetup || '').trim();
        if (!text) return [];
        return text.split('\n').map(l => l.trim()).filter(Boolean).map(line => {
          const colonIdx = line.indexOf(':');
          if (colonIdx > 0 && colonIdx < 35) {
            return {
              label: line.substring(0, colonIdx).trim(),
              value: line.substring(colonIdx + 1).trim()
            };
          }
          return {
            label: null,
            value: line
          };
        });
      });

      // =======================================================================
      // REDES SOCIAIS & LINKS DO PERFIL
      // =======================================================================
      const getSocialUrl = (type, val) => {
        if (!val || typeof val !== 'string') return '';
        const raw = val.trim();
        if (!raw) return '';
        if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;

        const cleanHandle = raw.replace(/^@+/, '');
        switch (type) {
          case 'twitter':
          case 'x':
            return `https://x.com/${cleanHandle}`;
          case 'instagram':
            return `https://instagram.com/${cleanHandle}`;
          case 'steam':
            if (raw.includes('steamcommunity.com')) return `https://${raw.replace(/^https?:\/\//, '')}`;
            if (/^\d{17}$/.test(raw)) return `https://steamcommunity.com/profiles/${raw}`;
            return `https://steamcommunity.com/id/${cleanHandle}`;
          case 'twitch':
            return `https://twitch.tv/${cleanHandle}`;
          case 'youtube':
            if (raw.includes('youtube.com') || raw.includes('youtu.be')) return `https://${raw.replace(/^https?:\/\//, '')}`;
            return `https://youtube.com/@${cleanHandle}`;
          case 'discord':
            if (raw.includes('discord.gg') || raw.includes('discord.com')) return `https://${raw.replace(/^https?:\/\//, '')}`;
            return `https://discord.com/users/${cleanHandle}`;
          case 'website':
          default:
            return `https://${raw}`;
        }
      };

      const getSocialDisplay = (type, val) => {
        if (!val || typeof val !== 'string') return '';
        const raw = val.trim();
        if (!raw) return '';

        try {
          if (raw.startsWith('http://') || raw.startsWith('https://')) {
            const urlObj = new URL(raw);
            const path = urlObj.pathname.replace(/^\/+|\/+$/g, '');
            if (type === 'twitter' || type === 'x') {
              return '@' + (path.split('/')[0] || urlObj.hostname);
            }
            if (type === 'instagram') {
              return '@' + (path.split('/')[0] || urlObj.hostname);
            }
            if (type === 'youtube') {
              const part = path.split('/')[0] || '';
              return part.startsWith('@') ? part : ('@' + part);
            }
            if (type === 'twitch') {
              return path.split('/')[0] || urlObj.hostname;
            }
            if (type === 'steam') {
              const parts = path.split('/');
              return parts[parts.length - 1] || 'Steam';
            }
            if (type === 'website') {
              return urlObj.hostname.replace(/^www\./, '');
            }
            return urlObj.hostname.replace(/^www\./, '');
          }
        } catch (e) {}

        const cleanHandle = raw.replace(/^@+/, '');
        if (type === 'twitter' || type === 'x' || type === 'instagram') {
          return `@${cleanHandle}`;
        }
        if (type === 'youtube') {
          return `@${cleanHandle}`;
        }
        return raw;
      };

      const hasSocialLinks = computed(() => {
        const p = userProfile.value;
        if (!p) return false;
        return Boolean(
          (p.socialTwitter && p.socialTwitter.trim()) ||
          (p.socialInstagram && p.socialInstagram.trim()) ||
          (p.socialWebsite && p.socialWebsite.trim()) ||
          (p.socialSteam && p.socialSteam.trim()) ||
          (p.socialTwitch && p.socialTwitch.trim()) ||
          (p.socialDiscord && p.socialDiscord.trim()) ||
          (p.socialYoutube && p.socialYoutube.trim())
        );
      });

      // =======================================================================
      // MODAL SOBRE & INFORMAÇÕES DO NOTA 11
      // =======================================================================
      const openAboutModal = () => {
        isAboutOpen.value = true;
        isToolsMenuOpen.value = false;
        refreshLucideIcons();
      };

      const closeAboutModal = () => {
        isAboutOpen.value = false;
      };

      const openExternalUrl = (url) => {
        if (!url) return;
        if (window.chrome && window.chrome.webview) {
          try {
            window.chrome.webview.postMessage({ action: 'open_url', url });
            return;
          } catch (e) {}
        }
        window.open(url, '_blank', 'noopener,noreferrer');
      };

      const handleAvatarUpload = (event) => {
        if (isPublicViewMode.value) return;
        const file = event.target.files[0];
        if (!file) return;
        if (file.size > 4 * 1024 * 1024) {
          showToast('A imagem de avatar deve ter no máximo 4MB.', 'error');
          return;
        }
        const reader = new FileReader();
        reader.onload = async (e) => {
          const rawUrl = e.target.result;
          let finalUrl = rawUrl;
          if (window.FeedService && typeof window.FeedService.createAvatarThumbnail === 'function') {
            try {
              const optimized = await window.FeedService.createAvatarThumbnail(rawUrl, 360, 140000);
              if (optimized) finalUrl = optimized;
            } catch (err) {}
          }
          editProfileForm.value.avatarUrl = finalUrl;
          showToast('Avatar carregado e otimizado com sucesso!', 'info');
        };
        reader.readAsDataURL(file);
      };

      const handleBannerUpload = (event) => {
        if (isPublicViewMode.value) return;
        const file = event.target.files[0];
        if (!file) return;
        if (file.size > 3 * 1024 * 1024) {
          showToast('A imagem de capa/banner deve ter no máximo 3MB.', 'error');
          return;
        }
        const reader = new FileReader();
        reader.onload = (e) => {
          editProfileForm.value.bannerUrl = e.target.result;
          editProfileForm.value.bannerPositionY = 50;
          showToast('Capa carregada! Ajuste o enquadramento abaixo se desejar.', 'info');
        };
        reader.readAsDataURL(file);
      };

      // Reposicionamento Interativo da Capa / Banner
      let isDraggingBanner = false;
      let bannerDragStartY = 0;
      let bannerDragInitialPos = 50;

      const startBannerDrag = (event) => {
        if (!editProfileForm.value.bannerUrl) return;
        isDraggingBanner = true;
        const clientY = event.clientY ?? (event.touches && event.touches[0] ? event.touches[0].clientY : 0);
        bannerDragStartY = clientY;
        bannerDragInitialPos = typeof editProfileForm.value.bannerPositionY === 'number' ? editProfileForm.value.bannerPositionY : 50;

        const onDragMove = (e) => {
          if (!isDraggingBanner) return;
          const currentY = e.clientY ?? (e.touches && e.touches[0] ? e.touches[0].clientY : bannerDragStartY);
          const deltaY = currentY - bannerDragStartY;
          // Arrastar para baixo move a imagem para baixo (revelando topo, ou seja, diminui Y)
          const newPos = Math.round(bannerDragInitialPos - (deltaY * 0.45));
          editProfileForm.value.bannerPositionY = Math.max(0, Math.min(100, newPos));
        };

        const onDragEnd = () => {
          isDraggingBanner = false;
          window.removeEventListener('mousemove', onDragMove);
          window.removeEventListener('mouseup', onDragEnd);
          window.removeEventListener('touchmove', onDragMove);
          window.removeEventListener('touchend', onDragEnd);
        };

        window.addEventListener('mousemove', onDragMove);
        window.addEventListener('mouseup', onDragEnd);
        window.addEventListener('touchmove', onDragMove);
        window.addEventListener('touchend', onDragEnd);
      };

      const setBannerPositionPreset = (val) => {
        editProfileForm.value.bannerPositionY = Math.max(0, Math.min(100, Math.round(val)));
      };

      const openResetProfileConfirm = () => {
        if (isPublicViewMode.value) return;
        isResetProfileConfirmOpen.value = true;
        refreshLucideIcons();
      };

      const confirmResetProfile = () => {
        if (isPublicViewMode.value) return;
        if (StorageService) {
          userProfile.value = StorageService.clearUserProfile();
        } else {
          userProfile.value = {
            name: 'Jogador',
            nickname: 'Gamer Master',
            avatarUrl: '',
            bannerUrl: '',
            bannerPositionY: 50,
            bio: 'Registro pessoal de jogos concluídos, tempos e avaliações.',
            favoritePlatform: 'PC',
            favoriteGenre: ''
          };
        }
        editProfileForm.value = {
          name: userProfile.value.name || '',
          nickname: userProfile.value.nickname || '',
          avatarUrl: userProfile.value.avatarUrl || '',
          bannerUrl: userProfile.value.bannerUrl || '',
          bannerPositionY: 50,
          bio: userProfile.value.bio || '',
          favoritePlatform: userProfile.value.favoritePlatform || 'PC',
          favoriteGenre: userProfile.value.favoriteGenre || ''
        };
        isResetProfileConfirmOpen.value = false;
        isEditProfileOpen.value = false;
        refreshStorageInfo();
        showToast('Perfil limpo e redefinido para o padrão!', 'info');
        refreshLucideIcons();
      };

      // =======================================================================
      // GERADOR DE SNAPSHOTS EM IMAGEM (.PNG) - COMPARTILHAMENTO & CORS RESOLVER
      // =======================================================================
      const preloadSnapshotImages = async () => {
        if (!window.ImageService) return;
        isPreloadingSnapshotCovers.value = true;
        try {
          let listToPreload = [];
          if (shareSnapshotType.value === 'stats') {
            listToPreload = [...(topLongestGames.value || [])];
          } else if (shareSnapshotType.value === 'game') {
            listToPreload = shareSelectedGame.value ? [shareSelectedGame.value] : [];
          } else {
            listToPreload = [...(shareGamesList.value || [])];
          }

          if (userProfile.value && userProfile.value.avatarUrl) {
            listToPreload.push({
              id: '__avatar__',
              title: userProfile.value.nickname || 'Avatar',
              platform: 'PC',
              coverUrl: userProfile.value.avatarUrl
            });
          }

          const map = await window.ImageService.preloadCovers(listToPreload);
          snapshotCoverMap.value = {
            ...snapshotCoverMap.value,
            ...map
          };
        } catch (err) {
          console.warn('Erro ao pré-carregar capas para snapshot:', err);
        } finally {
          isPreloadingSnapshotCovers.value = false;
        }
      };

      const getSnapshotCover = (game) => {
        if (!game) return '';
        const key = game.id || game.coverUrl || game.title;
        if (snapshotCoverMap.value[key]) {
          return snapshotCoverMap.value[key];
        }
        if (game.coverUrl) {
          return game.coverUrl;
        }
        return window.PlaceholderGenerator ? window.PlaceholderGenerator.generate(game.title || 'Jogo', game.platform || 'PC') : '';
      };

      const getSnapshotAvatar = () => {
        if (snapshotCoverMap.value['__avatar__']) {
          return snapshotCoverMap.value['__avatar__'];
        }
        return userProfile.value?.avatarUrl || '';
      };

      const clearReadySnapshot = () => {
        if (readySnapshotUrl.value) {
          try { URL.revokeObjectURL(readySnapshotUrl.value); } catch (e) {}
        }
        readySnapshotUrl.value = '';
        readySnapshotFile.value = null;
        snapshotNeedsGestureTap.value = false;
      };

      const storyGridClass = computed(() => {
        if (shareFormat.value !== 'story') {
          return 'grid grid-cols-4 sm:grid-cols-5 gap-3.5 my-5';
        }
        const count = shareGamesList.value.length;
        if (count <= 1) return 'snapshot-story-grid snapshot-story-grid-1';
        if (count <= 2) return 'snapshot-story-grid snapshot-story-grid-2-duo';
        if (count <= 4) return 'snapshot-story-grid snapshot-story-grid-2';
        if (count <= 9) return 'snapshot-story-grid snapshot-story-grid-3';
        return 'snapshot-story-grid snapshot-story-grid-4';
      });

      const updateSnapshotPreviewScale = () => {
        if (!isShareModalOpen.value || typeof document === 'undefined') return;
        const stage = document.getElementById('snapshot-preview-stage');
        const card = document.getElementById('snapshot-canvas-card');
        if (!stage || !card) return;
        const availableWidth = stage.clientWidth;
        if (!availableWidth || availableWidth <= 0) return;
        const targetWidth = 1080;
        const naturalHeight = card.scrollHeight || card.offsetHeight || (shareFormat.value === 'story' ? 1610 : 680);
        let scale = availableWidth >= targetWidth ? 1 : (availableWidth - 2) / targetWidth;
        // No desktop em formato Story (área segura 1080x1610), ajusta também pela altura para o usuário ver o Story inteiro de uma vez
        if (shareFormat.value === 'story' && !isMobileMode.value && typeof window !== 'undefined') {
          const maxPreviewHeight = Math.max(460, window.innerHeight * 0.64);
          scale = Math.min(scale, maxPreviewHeight / naturalHeight);
        }
        scale = Math.max(0.2, Math.min(1, scale));
        snapshotPreviewScale.value = Number(scale.toFixed(4));
        snapshotScaledHeight.value = Math.ceil(naturalHeight * snapshotPreviewScale.value);
      };

      const openShareModal = (type = 'nowPlaying', year = null, month = 'ALL', game = null) => {
        clearReadySnapshot();
        shareSnapshotType.value = type;
        if (game && game.id) {
          shareSelectedGameId.value = game.id;
        } else if (type === 'game' && !shareSelectedGameId.value && shareFinishedGamesOptions.value.length > 0) {
          shareSelectedGameId.value = shareFinishedGamesOptions.value[0].id;
        }
        if (year) {
          shareSelectedYear.value = year;
        } else if (type === 'year') {
          shareSelectedYear.value = selectedYearTab.value || currentCalendarYear;
        }
        shareSelectedMonth.value = month || 'ALL';
        isShareModalOpen.value = true;
        isToolsMenuOpen.value = false;
        nextTick(() => {
          refreshLucideIcons();
          updateSnapshotPreviewScale();
          setTimeout(updateSnapshotPreviewScale, 120);
          preloadSnapshotImages().then(() => nextTick(() => updateSnapshotPreviewScale()));
        });
      };

      const openGameShareModal = (game) => {
        if (!game) return;
        isDetailOpen.value = false;
        isFinishSharePromptOpen.value = false;
        recentlyFinishedGame.value = null;
        openShareModal('game', null, 'ALL', game);
      };

      const openFinishSharePrompt = (game) => {
        if (!game) return;
        recentlyFinishedGame.value = game;
        isFinishSharePromptOpen.value = true;
        nextTick(() => refreshLucideIcons());
      };

      const closeFinishSharePrompt = () => {
        isFinishSharePromptOpen.value = false;
        recentlyFinishedGame.value = null;
      };

      const confirmFinishShareAndOpen = () => {
        const target = recentlyFinishedGame.value;
        isFinishSharePromptOpen.value = false;
        recentlyFinishedGame.value = null;
        if (target) {
          openGameShareModal(target);
        }
      };

      const closeShareModal = () => {
        isShareModalOpen.value = false;
        clearReadySnapshot();
      };

      // Observadores para re-carregar capas e recalcular escala quando o usuário mudar opções no snapshot
      watch([shareSnapshotType, shareFormat, shareSelectedYear, shareSelectedMonth, shareSelectedGameId, shareTheme, shareShowStats, shareShowProfile, shareShowDates, shareShowHighlights, () => shareGamesList.value.length], () => {
        clearReadySnapshot();
        if (shareSnapshotType.value === 'game' && !shareSelectedGameId.value && shareFinishedGamesOptions.value.length > 0) {
          shareSelectedGameId.value = shareFinishedGamesOptions.value[0].id;
        }
        if (isShareModalOpen.value) {
          nextTick(() => {
            refreshLucideIcons();
            updateSnapshotPreviewScale();
            setTimeout(updateSnapshotPreviewScale, 120);
            preloadSnapshotImages().then(() => nextTick(() => updateSnapshotPreviewScale()));
          });
        }
      });

      watch(shareSelectedYear, (newYear) => {
        if (newYear === 'ALL') {
          shareSelectedMonth.value = 'ALL';
        }
      });

      const getSnapshotTitle = () => {
        if (shareSnapshotType.value === 'game') {
          const g = shareSelectedGame.value;
          if (g && g.rating === 11) {
            return 'OBRA-PRIMA ZERADA!';
          }
          if (g && (g.isPlatinum || g.completionCondition === 'Platinado/Perfeitos')) {
            return 'JOGO PLATINADO & FINALIZADO!';
          }
          return 'JOGO FINALIZADO!';
        }
        if (shareSnapshotType.value === 'nowPlaying') {
          return 'O QUE ESTOU JOGANDO AGORA';
        }
        if (shareSnapshotType.value === 'stats') {
          return 'ESTATÍSTICAS & ANALYTICS DA COLEÇÃO';
        }
        if (shareSelectedYear.value === 'ALL') {
          return 'JOGOS ZERADOS - BIBLIOTECA COMPLETA';
        }
        if (shareSelectedMonth.value && shareSelectedMonth.value !== 'ALL') {
          const mObj = MONTH_NAMES.find(m => m.value === Number(shareSelectedMonth.value));
          const mName = mObj ? mObj.name.toUpperCase() : `MÊS ${shareSelectedMonth.value}`;
          return `JOGOS ZERADOS EM ${mName} DE ${shareSelectedYear.value}`;
        }
        return `JOGOS ZERADOS EM ${shareSelectedYear.value}`;
      };

      const buildSnapshotFilename = () => {
        let typeLabel = 'estatisticas_colecao';
        if (shareSnapshotType.value === 'game' && shareSelectedGame.value) {
          const safeSlug = (shareSelectedGame.value.title || 'jogo')
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '')
            .slice(0, 40) || 'jogo';
          typeLabel = `zerado_${safeSlug}`;
        } else if (shareSnapshotType.value === 'nowPlaying') {
          typeLabel = 'jogando_agora';
        } else if (shareSnapshotType.value === 'year') {
          typeLabel = `zerados_${shareSelectedYear.value}`;
          if (shareSelectedMonth.value && shareSelectedMonth.value !== 'ALL') {
            typeLabel = `zerados_${shareSelectedYear.value}_mes_${String(shareSelectedMonth.value).padStart(2, '0')}`;
          }
        }
        const fmtSuffix = shareFormat.value === 'story' ? '_story' : '';
        return `nota11_${typeLabel}${fmtSuffix}_${Date.now()}.png`;
      };

      const renderSnapshotBlob = async () => {
        const node = document.getElementById('snapshot-canvas-card');
        if (!node) throw new Error('Elemento do snapshot não encontrado.');
        if (!window.htmlToImage) throw new Error('Motor de imagem ainda não carregado.');

        // 1. Garante que as capas foram convertidas para Data URLs locais imunes a CORS
        await preloadSnapshotImages();
        await nextTick();
        refreshLucideIcons();

        // 2. Aguarda carregamento de todas as imagens internas
        const imgElements = Array.from(node.querySelectorAll('img'));
        await Promise.all(imgElements.map(img => {
          if (img.complete && img.naturalWidth > 0) return Promise.resolve();
          return new Promise(res => {
            img.onload = res;
            img.onerror = res;
            setTimeout(res, 2500);
          });
        }));

        await new Promise(r => setTimeout(r, 120));

        // 3. Limita pixelRatio no mobile/Stories para nitidez 1080p sem estourar memória do canvas
        const cardWidth = 1080;
        const measuredHeight = node.scrollHeight || node.offsetHeight || 800;
        const cardHeight = shareFormat.value === 'story' ? Math.max(1610, measuredHeight) : Math.max(400, measuredHeight);
        let ratio = (isMobileMode.value || shareFormat.value === 'story') ? 1.5 : 2;
        const maxPixels = isMobileMode.value ? 10500000 : 24000000;
        if (cardWidth * cardHeight * ratio * ratio > maxPixels) {
          ratio = Math.max(1, Math.sqrt(maxPixels / (cardWidth * cardHeight)));
        }

        const blob = await window.htmlToImage.toBlob(node, {
          quality: 0.96,
          pixelRatio: Number(ratio.toFixed(2)),
          width: cardWidth,
          height: cardHeight,
          cacheBust: false,
          style: {
            transform: 'none',
            margin: '0'
          }
        });

        if (!blob) throw new Error('Falha ao gerar arquivo PNG.');
        return blob;
      };

      const triggerBlobDownload = (blob, filename) => {
        const url = URL.createObjectURL(blob);
        clearReadySnapshot();
        readySnapshotUrl.value = url;
        readySnapshotFile.value = typeof File !== 'undefined' ? new File([blob], filename, { type: 'image/png' }) : null;

        const link = document.createElement('a');
        link.download = filename;
        link.href = url;
        link.rel = 'noopener';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      };

      const shareNativeSnapshot = async () => {
        if (!window.htmlToImage) {
          showToast('Aguarde o carregamento do motor de imagem...', 'warning');
          return;
        }

        // Se a imagem já estiver pronta (ex: 2º toque síncrono no iOS Safari), abre o share sheet imediatamente!
        if (readySnapshotFile.value && typeof navigator !== 'undefined' && navigator.share) {
          const cachedFile = readySnapshotFile.value;
          try {
            if (!navigator.canShare || navigator.canShare({ files: [cachedFile] })) {
              await navigator.share({
                title: 'Nota 11 - ' + getSnapshotTitle(),
                text: 'Minha coleção no Nota 11 Game Tracker',
                files: [cachedFile]
              });
              snapshotNeedsGestureTap.value = false;
              showToast('Imagem compartilhada com sucesso!', 'success');
              return;
            }
          } catch (err) {
            if (err && err.name === 'AbortError') return;
          }
        }

        isGeneratingSnapshot.value = true;
        try {
          const blob = await renderSnapshotBlob();
          const filename = buildSnapshotFilename();
          const file = typeof File !== 'undefined' ? new File([blob], filename, { type: 'image/png' }) : null;

          clearReadySnapshot();
          readySnapshotUrl.value = URL.createObjectURL(blob);
          readySnapshotFile.value = file;

          if (file && typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
            try {
              await navigator.share({
                title: 'Nota 11 - ' + getSnapshotTitle(),
                text: 'Minha coleção no Nota 11 Game Tracker',
                files: [file]
              });
              snapshotNeedsGestureTap.value = false;
              showToast('Imagem compartilhada com sucesso!', 'success');
              return;
            } catch (shareErr) {
              if (shareErr && shareErr.name === 'AbortError') {
                return;
              }
              // iOS Safari pode rejeitar navigator.share após operação assíncrona longa; libera 2º toque instantâneo
              snapshotNeedsGestureTap.value = true;
              showToast('Imagem pronta! Toque no botão "Enviar agora" para abrir o compartilhamento.', 'info');
              nextTick(() => refreshLucideIcons());
              return;
            }
          }

          // Fallback para navegadores sem Web Share de arquivos: baixa o PNG diretamente
          triggerBlobDownload(blob, filename);
          showToast('Imagem PNG salva! Você já pode compartilhar da sua galeria.', 'success');
        } catch (err) {
          console.error('Native share snapshot error:', err);
          showToast('Erro ao gerar imagem para compartilhar. ' + (err.message || ''), 'error');
        } finally {
          isGeneratingSnapshot.value = false;
          nextTick(() => refreshLucideIcons());
        }
      };

      const downloadSnapshotPng = async () => {
        if (!window.htmlToImage) {
          showToast('Aguarde o carregamento do motor de imagem...', 'warning');
          return;
        }

        isGeneratingSnapshot.value = true;
        try {
          const blob = await renderSnapshotBlob();
          const filename = buildSnapshotFilename();
          triggerBlobDownload(blob, filename);
          showToast('🎉 Imagem PNG exportada com sucesso!', 'success');
        } catch (err) {
          console.error('Snapshot error:', err);
          showToast('Erro ao exportar imagem. ' + (err.message || ''), 'error');
        } finally {
          isGeneratingSnapshot.value = false;
          nextTick(() => refreshLucideIcons());
        }
      };

      const copySnapshotToClipboard = async () => {
        if (!window.htmlToImage) {
          showToast('Aguarde o carregamento do motor de imagem...', 'warning');
          return;
        }

        if (!navigator.clipboard || !window.ClipboardItem) {
          showToast('Seu navegador não suporta cópia direta de imagem. Use Compartilhar ou Baixar PNG.', 'warning');
          return;
        }

        isGeneratingSnapshot.value = true;
        try {
          // Passa Promise diretamente para ClipboardItem (preserva user-gesture no Safari/Chrome)
          try {
            const blobPromise = renderSnapshotBlob();
            await navigator.clipboard.write([
              new ClipboardItem({ 'image/png': blobPromise })
            ]);
          } catch (promiseErr) {
            const blob = await renderSnapshotBlob();
            await navigator.clipboard.write([
              new ClipboardItem({ 'image/png': blob })
            ]);
          }

          showToast('📋 Imagem copiada! Cole no Discord, WhatsApp ou redes sociais.', 'success');
        } catch (err) {
          console.error('Clipboard copy error:', err);
          showToast('Não foi possível copiar direto neste navegador. Use Compartilhar ou Baixar PNG.', 'warning');
        } finally {
          isGeneratingSnapshot.value = false;
        }
      };

      // =======================================================================
      // ABA "COLEÇÃO" DE JOGOS + IMPORTAÇÃO EM MASSA + ROLETA DE JOGOS (ETAPA 1)
      // =======================================================================
      const normalizeCollectionTitleKey = (title) => {
        return String(title || '')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, ' ')
          .trim();
      };

      const libraryStatusByTitleMap = computed(() => {
        const map = new Map();
        const priorityRank = { 'Jogando': 3, 'Zerado': 2, 'Backlog': 1 };
        (games.value || []).forEach(g => {
          const key = normalizeCollectionTitleKey(g.title);
          if (!key) return;
          const st = g.isNowPlaying && g.status !== 'Zerado'
            ? 'Jogando'
            : (g.status === 'Zerado' ? 'Zerado' : (g.status === 'Backlog' ? 'Backlog' : (g.status === 'Jogando' ? 'Jogando' : null)));
          if (!st) return;
          const existing = map.get(key);
          if (!existing || (priorityRank[st] || 0) > (priorityRank[existing.status] || 0)) {
            map.set(key, { status: st, game: g });
          }
        });
        return map;
      });

      const getCollectionLibraryStatus = (colItem) => {
        if (!colItem || !colItem.title) return null;
        const entry = libraryStatusByTitleMap.value.get(normalizeCollectionTitleKey(colItem.title));
        return entry ? entry.status : null;
      };

      const getCollectionCoverUrl = (colItem) => {
        if (!colItem) return '';
        if (colItem.coverUrl && colItem.coverUrl.trim()) return colItem.coverUrl.trim();
        return window.PlaceholderGenerator
          ? window.PlaceholderGenerator.generate(colItem.title || 'Jogo', colItem.platform || 'PC')
          : '';
      };

      const collectionAvailablePlatforms = computed(() => {
        const counts = {};
        (collectionGames.value || []).forEach(g => {
          const p = (g.platform || 'PC').trim();
          counts[p] = (counts[p] || 0) + 1;
        });
        return Object.keys(counts)
          .map(name => ({ name, count: counts[name] }))
          .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'pt-BR'));
      });

      const collectionAvailableStores = computed(() => {
        const counts = {};
        (collectionGames.value || []).forEach(g => {
          const s = (g.store || '').trim();
          if (!s) return;
          counts[s] = (counts[s] || 0) + 1;
        });
        return Object.keys(counts)
          .map(name => ({ name, count: counts[name] }))
          .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'pt-BR'));
      });

      const collectionStats = computed(() => {
        const list = collectionGames.value || [];
        let finishedCount = 0;
        let playingCount = 0;
        let backlogCount = 0;
        let unplayedCount = 0;
        let missingCoversCount = 0;

        list.forEach(item => {
          const st = getCollectionLibraryStatus(item);
          if (st === 'Zerado') finishedCount++;
          else if (st === 'Jogando') playingCount++;
          else if (st === 'Backlog') {
            backlogCount++;
            unplayedCount++;
          } else {
            unplayedCount++;
          }
          if (!item.coverUrl || !String(item.coverUrl).trim().startsWith('http')) {
            missingCoversCount++;
          }
        });

        return {
          total: list.length,
          finishedCount,
          playingCount,
          backlogCount,
          unplayedCount,
          missingCoversCount
        };
      });

      const filteredCollectionGames = computed(() => {
        const list = collectionGames.value || [];
        const q = normalizeCollectionTitleKey(collectionSearch.value);
        const platFilter = collectionPlatformFilter.value;
        const storeFilter = collectionStoreFilter.value;
        const statusFilter = collectionStatusFilter.value;

        const filtered = list.filter(item => {
          if (platFilter !== 'ALL' && (item.platform || 'PC').trim() !== platFilter) return false;
          if (storeFilter !== 'ALL' && (item.store || '').trim() !== storeFilter) return false;

          if (statusFilter === 'unplayed') {
            const st = getCollectionLibraryStatus(item);
            if (st === 'Zerado' || st === 'Jogando') return false;
          } else if (statusFilter === 'tracked') {
            if (!getCollectionLibraryStatus(item)) return false;
          }

          if (q) {
            const titleKey = normalizeCollectionTitleKey(item.title);
            const platKey = normalizeCollectionTitleKey(item.platform);
            const storeKey = normalizeCollectionTitleKey(item.store);
            if (!titleKey.includes(q) && !platKey.includes(q) && !storeKey.includes(q)) return false;
          }
          return true;
        });

        const sort = collectionSort.value;
        return [...filtered].sort((a, b) => {
          if (sort === 'titleAsc') {
            return (a.title || '').localeCompare(b.title || '', 'pt-BR');
          }
          if (sort === 'platformAsc') {
            const pd = (a.platform || '').localeCompare(b.platform || '', 'pt-BR');
            return pd !== 0 ? pd : (a.title || '').localeCompare(b.title || '', 'pt-BR');
          }
          // Padrão: adicionados mais recentemente primeiro
          const tA = a.addedAt ? Date.parse(a.addedAt) || 0 : 0;
          const tB = b.addedAt ? Date.parse(b.addedAt) || 0 : 0;
          if (tB !== tA) return tB - tA;
          return (a.title || '').localeCompare(b.title || '', 'pt-BR');
        });
      });

      const visibleCollectionGames = computed(() => {
        return filteredCollectionGames.value.slice(0, collectionVisibleLimit.value);
      });

      const hasMoreCollectionGames = computed(() => {
        return filteredCollectionGames.value.length > collectionVisibleLimit.value;
      });

      const loadMoreCollectionGames = () => {
        collectionVisibleLimit.value += 48;
        nextTick(() => refreshLucideIcons());
      };

      const resetCollectionFilters = () => {
        collectionSearch.value = '';
        collectionPlatformFilter.value = 'ALL';
        collectionStoreFilter.value = 'ALL';
        collectionStatusFilter.value = 'ALL';
        collectionVisibleLimit.value = 48;
      };

      watch([collectionSearch, collectionPlatformFilter, collectionStoreFilter, collectionStatusFilter, collectionSort], () => {
        collectionVisibleLimit.value = 48;
      });

      const persistCollection = () => {
        if (StorageService && StorageService.saveCollection) {
          StorageService.saveCollection(collectionGames.value);
        }
        refreshStorageInfo();
      };

      // --- Modal Cadastro Manual / Edição ---
      const openCollectionAddModal = () => {
        if (isPublicViewMode.value) return;
        isCollectionEditMode.value = false;
        collectionForm.value = {
          id: null,
          title: '',
          platform: collectionPlatformFilter.value !== 'ALL' ? collectionPlatformFilter.value : 'PC',
          store: collectionStoreFilter.value !== 'ALL' ? collectionStoreFilter.value : 'Steam',
          coverUrl: '',
          externalId: ''
        };
        collectionCoverCandidates.value = [];
        isCollectionFormOpen.value = true;
        nextTick(() => refreshLucideIcons());
      };

      const openCollectionEditModal = (item) => {
        if (isPublicViewMode.value || !item) return;
        isCollectionEditMode.value = true;
        collectionForm.value = {
          id: item.id,
          title: item.title || '',
          platform: item.platform || 'PC',
          store: item.store || '',
          coverUrl: item.coverUrl || '',
          externalId: item.externalId || ''
        };
        collectionCoverCandidates.value = [];
        isCollectionFormOpen.value = true;
        nextTick(() => refreshLucideIcons());
      };

      const closeCollectionFormModal = () => {
        isCollectionFormOpen.value = false;
        collectionCoverCandidates.value = [];
      };

      const searchCollectionCover = async () => {
        const title = (collectionForm.value.title || '').trim();
        if (!title) {
          showToast('Digite o nome do jogo para buscar a capa.', 'warning');
          return;
        }
        if (!window.IgdbService) {
          showToast('Serviço de capas IGDB indisponível.', 'warning');
          return;
        }
        collectionCoverSearchLoading.value = true;
        collectionCoverCandidates.value = [];
        try {
          const creds = getScraperCredentials();
          const results = await window.IgdbService.searchGames(title, collectionForm.value.platform || 'PC', creds);
          const list = Array.isArray(results) ? results.filter(r => r && r.coverUrl).slice(0, 6) : [];
          collectionCoverCandidates.value = list;
          if (list.length === 0) {
            showToast('Nenhuma capa encontrada automaticamente. Você pode colar uma URL direta.', 'info');
          }
        } catch (err) {
          console.warn('[Coleção] Erro ao buscar capa:', err);
          showToast('Não foi possível buscar capas agora. Tente colar a URL da capa.', 'warning');
        } finally {
          collectionCoverSearchLoading.value = false;
        }
      };

      const selectCollectionCoverCandidate = (cand) => {
        if (!cand) return;
        if (cand.coverUrl) collectionForm.value.coverUrl = cand.coverUrl;
        if (cand.title && !collectionForm.value.title.trim()) collectionForm.value.title = cand.title;
        collectionCoverCandidates.value = [];
      };

      const saveCollectionForm = () => {
        if (isPublicViewMode.value) return;
        const title = (collectionForm.value.title || '').trim();
        if (!title) {
          showToast('Informe o nome do jogo.', 'warning');
          return;
        }

        const sanitized = StorageService && StorageService.sanitizeCollectionItem
          ? StorageService.sanitizeCollectionItem(collectionForm.value)
          : {
              id: collectionForm.value.id || `col_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
              title,
              platform: (collectionForm.value.platform || 'PC').trim(),
              store: (collectionForm.value.store || '').trim(),
              coverUrl: (collectionForm.value.coverUrl || '').trim(),
              externalId: (collectionForm.value.externalId || '').trim(),
              addedAt: new Date().toISOString()
            };

        if (isCollectionEditMode.value && collectionForm.value.id) {
          const idx = collectionGames.value.findIndex(g => g.id === collectionForm.value.id);
          if (idx !== -1) {
            collectionGames.value[idx] = {
              ...collectionGames.value[idx],
              title: sanitized.title,
              platform: sanitized.platform,
              store: sanitized.store,
              coverUrl: sanitized.coverUrl,
              externalId: sanitized.externalId
            };
          }
          persistCollection();
          closeCollectionFormModal();
          showToast(`"${sanitized.title}" atualizado na Coleção!`, 'success');
        } else {
          collectionGames.value.unshift(sanitized);
          persistCollection();
          closeCollectionFormModal();
          showToast(`"${sanitized.title}" adicionado à Coleção!`, 'success');
        }
        nextTick(() => refreshLucideIcons());
      };

      const deleteCollectionItem = (item) => {
        if (isPublicViewMode.value || !item) return;
        collectionGames.value = collectionGames.value.filter(g => g.id !== item.id);
        persistCollection();
        showToast(`"${item.title}" removido da Coleção.`, 'info');
      };

      const openClearCollectionConfirm = () => {
        if (isPublicViewMode.value || collectionGames.value.length === 0) return;
        isCollectionClearConfirmOpen.value = true;
        nextTick(() => refreshLucideIcons());
      };

      const closeClearCollectionConfirm = () => {
        isCollectionClearConfirmOpen.value = false;
      };

      const confirmClearAllCollection = () => {
        if (isPublicViewMode.value) return;
        const removedCount = collectionGames.value.length;
        collectionGames.value = [];
        persistCollection();
        resetCollectionFilters();
        isCollectionClearConfirmOpen.value = false;
        showToast(`🗑️ Coleção limpa (${removedCount} ${removedCount === 1 ? 'jogo removido' : 'jogos removidos'}). Sua biblioteca de Jogando, Zerados e Backlog foi preservada.`, 'info');
        nextTick(() => refreshLucideIcons());
      };

      // --- Enviar Jogo da Coleção direto para "Zerado", "Jogando" ou "Backlog" ---
      const sendCollectionGameToLibrary = (colItem, targetStatus = 'Backlog', closeRouletteAfter = false) => {
        if (isPublicViewMode.value || !colItem) return;
        const target = targetStatus === 'Zerado' ? 'Zerado' : (targetStatus === 'Jogando' ? 'Jogando' : 'Backlog');
        const key = normalizeCollectionTitleKey(colItem.title);
        const existingIdx = (games.value || []).findIndex(g => normalizeCollectionTitleKey(g.title) === key);

        const rawPlat = String(colItem.platform || 'PC').trim();
        const normalizedPlat = rawPlat.toLowerCase() === 'pc' ? 'PC - Computador' : rawPlat;

        // Fluxo direto para "Zerado": abre formulário já preenchido (capa, nome, plataforma)
        // para informar nota (1-11), ano/data e tempo sem sair da aba Coleção!
        if (target === 'Zerado') {
          if (closeRouletteAfter) closeRouletteModal();
          if (existingIdx !== -1) {
            const existing = games.value[existingIdx];
            if (existing.status === 'Zerado') {
              showToast(`"${colItem.title}" já está registrado em Jogos Zerados!`, 'info');
              return;
            }
            if (!existing.coverUrl && colItem.coverUrl) {
              existing.coverUrl = colItem.coverUrl;
            }
            openQuickFinish(existing);
            return;
          }

          const today = new Date().toISOString().split('T')[0];
          const currentYear = new Date().getFullYear();
          const coverFinal = colItem.coverUrl && colItem.coverUrl.trim() ? colItem.coverUrl.trim() : '';

          isEditMode.value = false;
          hasSavedDraft.value = false;
          stayOnCollectionAfterSave = true;
          gameForm.value = {
            id: null,
            title: colItem.title,
            platform: normalizedPlat,
            genre: '',
            status: 'Zerado',
            rating: 10,
            dateMode: 'exact',
            completionDate: today,
            completionYear: currentYear,
            isReleaseDateOnly: false,
            releaseYear: null,
            playtime: '00:00:00',
            playtimeHours: 0,
            completionCondition: 'Condição Padrão',
            isHandheld: normalizedPlat === 'PC - Steam Deck' || normalizedPlat === 'PC - Rog Ally',
            isEarlyAccess: false,
            isRecomp: false,
            isPlatinum: false,
            isReplay: false,
            isNowPlaying: false,
            priority: '',
            playingCategory: null,
            coverUrl: coverFinal,
            igdbId: ''
          };
          isAddEditOpen.value = true;
          nextTick(() => refreshLucideIcons());
          return;
        }

        if (existingIdx !== -1) {
          const existing = games.value[existingIdx];
          if (target === 'Jogando') {
            if (existing.status === 'Jogando' || existing.isNowPlaying) {
              showToast(`"${colItem.title}" já está em Jogando Agora!`, 'info');
              if (closeRouletteAfter) closeRouletteModal();
              return;
            }
            if (existing.status === 'Backlog') {
              existing.status = 'Jogando';
              existing.isNowPlaying = true;
              existing.updatedAt = new Date().toISOString();
              if (!existing.coverUrl && colItem.coverUrl) existing.coverUrl = colItem.coverUrl;
              StorageService.saveGames(games.value);
              refreshStorageInfo();
              publishAutoGameActivity('playing', existing);
              showToast(`🎮 "${colItem.title}" movido do Backlog para Jogando Agora!`, 'success');
              if (closeRouletteAfter) closeRouletteModal();
              return;
            }
            if (existing.status === 'Zerado') {
              existing.isNowPlaying = true;
              existing.isReplay = true;
              existing.updatedAt = new Date().toISOString();
              StorageService.saveGames(games.value);
              refreshStorageInfo();
              publishAutoGameActivity('playing', existing);
              showToast(`🎮 "${colItem.title}" reativado em Jogando Agora (Rejogatina)!`, 'success');
              if (closeRouletteAfter) closeRouletteModal();
              return;
            }
          } else if (target === 'Backlog') {
            if (existing.status === 'Backlog') {
              showToast(`"${colItem.title}" já está no seu Backlog!`, 'info');
              if (closeRouletteAfter) closeRouletteModal();
              return;
            }
            if (existing.status === 'Jogando') {
              showToast(`"${colItem.title}" já está em Jogando Agora!`, 'info');
              if (closeRouletteAfter) closeRouletteModal();
              return;
            }
            if (existing.status === 'Zerado') {
              showToast(`"${colItem.title}" já está registrado em Jogos Zerados!`, 'info');
              if (closeRouletteAfter) closeRouletteModal();
              return;
            }
          }
        }

        const coverFinal = colItem.coverUrl && colItem.coverUrl.trim()
          ? colItem.coverUrl.trim()
          : (window.PlaceholderGenerator ? window.PlaceholderGenerator.generate(colItem.title, normalizedPlat) : '');

        const newGame = {
          id: `game_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          title: colItem.title,
          platform: normalizedPlat,
          genre: '',
          status: target,
          rating: null,
          completionDate: null,
          completionYear: null,
          playtime: '00:00:00',
          playtimeHours: 0,
          completionCondition: 'Condição Padrão',
          isHandheld: false,
          isEarlyAccess: false,
          isRecomp: false,
          isReleaseDateOnly: false,
          isPlatinum: false,
          isReplay: false,
          isNowPlaying: target === 'Jogando',
          priority: target === 'Backlog' ? 'Média' : null,
          playingCategory: null,
          coverUrl: coverFinal,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };

        games.value.unshift(newGame);
        StorageService.saveGames(games.value);
        refreshStorageInfo();
        publishAutoGameActivity(target === 'Jogando' ? 'playing' : 'backlog', newGame);
        showToast(
          target === 'Jogando'
            ? `🎮 "${colItem.title}" adicionado em Jogando Agora!`
            : `📌 "${colItem.title}" adicionado ao Backlog!`,
          'success'
        );
        if (closeRouletteAfter) closeRouletteModal();
        nextTick(() => refreshLucideIcons());
      };

      const checkStoreProxyStatus = async () => {
        if (!window.StoreImportService || typeof window.StoreImportService.checkStatus !== 'function') {
          storeProxyStatus.value = {
            checked: true,
            available: false,
            mode: 'unavailable',
            hasServerSteamKey: false,
            isNotDeployed: true,
            error: 'Serviço StoreImportService não carregado.'
          };
          return;
        }
        storeProxyStatus.value = {
          ...storeProxyStatus.value,
          checked: false,
          mode: 'checking'
        };
        const st = await window.StoreImportService.checkStatus();
        storeProxyStatus.value = st;
      };

      // --- Modal Importação em Massa (Steam / GOG / Lista de Texto / CSV / JSON) ---
      const openCollectionImportModal = (initialMode = 'steam') => {
        if (isPublicViewMode.value) return;
        const validModes = ['steam', 'gog', 'text', 'file'];
        collectionImportMode.value = validModes.includes(initialMode) ? initialMode : 'steam';
        collectionImportText.value = '';
        collectionImportFileName.value = '';
        collectionImportPreview.value = [];
        collectionImportStats.value = { totalParsed: 0, duplicates: 0, newCount: 0 };
        storeSyncStatusMsg.value = '';
        storeSyncErrorMsg.value = '';
        storeSyncLoadingText.value = '';
        storeSyncNeedsDeploy.value = false;
        isStoreSyncLoading.value = false;

        if (window.StoreImportService) {
          const prefs = window.StoreImportService.loadPrefs();
          steamImportProfile.value = prefs.steamProfile || (userProfile.value && userProfile.value.socialSteam) || '';
          steamImportApiKey.value = prefs.steamApiKey || '';
          gogImportUsername.value = prefs.gogUsername || '';
        } else if (userProfile.value && userProfile.value.socialSteam && !steamImportProfile.value) {
          steamImportProfile.value = userProfile.value.socialSteam;
        }

        isCollectionImportOpen.value = true;
        checkStoreProxyStatus();
        nextTick(() => refreshLucideIcons());
      };

      const closeCollectionImportModal = () => {
        if (isStoreSyncLoading.value) return;
        isCollectionImportOpen.value = false;
      };

      const setCollectionImportMode = (mode) => {
        if (isStoreSyncLoading.value) return;
        collectionImportMode.value = mode;
        storeSyncErrorMsg.value = '';
        storeSyncStatusMsg.value = '';
        storeSyncNeedsDeploy.value = false;
        if (mode === 'text') {
          refreshCollectionTextPreview();
        } else {
          collectionImportPreview.value = [];
          collectionImportStats.value = { totalParsed: 0, duplicates: 0, newCount: 0 };
        }
        nextTick(() => refreshLucideIcons());
      };

      const fetchSteamCollectionPreview = async () => {
        if (!window.StoreImportService) {
          storeSyncErrorMsg.value = 'Serviço de importação de lojas não carregado.';
          showToast(storeSyncErrorMsg.value, 'error');
          return;
        }
        const profile = (steamImportProfile.value || '').trim();
        if (!profile) {
          storeSyncErrorMsg.value = 'Informe seu SteamID64, nome personalizado ou link do perfil Steam.';
          showToast(storeSyncErrorMsg.value, 'warning');
          return;
        }

        isStoreSyncLoading.value = true;
        storeSyncLoadingText.value = 'Conectando ao proxy e consultando sua biblioteca na API da Steam...';
        storeSyncErrorMsg.value = '';
        storeSyncStatusMsg.value = '';
        storeSyncNeedsDeploy.value = false;
        collectionImportPreview.value = [];
        collectionImportStats.value = { totalParsed: 0, duplicates: 0, newCount: 0 };

        try {
          const res = await window.StoreImportService.fetchSteamLibrary(profile, '');
          const gamesList = Array.isArray(res && res.games) ? res.games : [];
          if (gamesList.length === 0) {
            storeSyncErrorMsg.value = 'Nenhum jogo encontrado. Verifique se o perfil e "Detalhes dos jogos" estão definidos como Públicos na Steam.';
            showToast('Nenhum jogo retornado pela Steam. Verifique a privacidade do perfil.', 'warning');
            return;
          }

          computeImportPreviewStats(gamesList);
          storeSyncStatusMsg.value = `✓ ${gamesList.length} jogos encontrados na Steam com capas HD oficiais! Revise abaixo e clique em Importar.`;
          showToast(`🎮 ${gamesList.length} jogos encontrados na Steam!`, 'success');
          nextTick(() => refreshLucideIcons());
        } catch (err) {
          console.error('[SteamSync] Erro:', err);
          if (err && err.isMissingApiKey) {
            storeSyncErrorMsg.value = 'O servidor ainda não possui a secret STEAM_API_KEY configurada. Para importar agora sem precisar de nenhuma API Key, use a opção "Importar Página Salva (.HTML da Steam ou SteamDB)" logo abaixo!';
          } else {
            storeSyncErrorMsg.value = err.message || 'Não foi possível carregar sua biblioteca Steam.';
          }
          storeSyncNeedsDeploy.value = Boolean(err && err.isNotDeployed);
          showToast(storeSyncNeedsDeploy.value ? 'Edge Function store-proxy ainda não publicada no Supabase.' : 'Use a importação por arquivo .HTML (sem API Key) ou configure a secret no Supabase.', 'warning');
        } finally {
          isStoreSyncLoading.value = false;
          storeSyncLoadingText.value = '';
        }
      };

      const fetchGogCollectionPreview = async () => {
        if (!window.StoreImportService) {
          storeSyncErrorMsg.value = 'Serviço de importação de lojas não carregado.';
          showToast(storeSyncErrorMsg.value, 'error');
          return;
        }
        const user = (gogImportUsername.value || '').trim();
        if (!user) {
          storeSyncErrorMsg.value = 'Informe seu nome de usuário ou link do perfil público da GOG.';
          showToast(storeSyncErrorMsg.value, 'warning');
          return;
        }

        isStoreSyncLoading.value = true;
        storeSyncLoadingText.value = 'Consultando páginas públicas da sua biblioteca na GOG...';
        storeSyncErrorMsg.value = '';
        storeSyncStatusMsg.value = '';
        storeSyncNeedsDeploy.value = false;
        collectionImportPreview.value = [];
        collectionImportStats.value = { totalParsed: 0, duplicates: 0, newCount: 0 };

        try {
          const res = await window.StoreImportService.fetchGogLibrary(user);
          const gamesList = Array.isArray(res && res.games) ? res.games : [];
          if (gamesList.length === 0) {
            storeSyncErrorMsg.value = 'Nenhum jogo visível neste perfil GOG. Verifique se "Jogos" está como Público nas configurações da GOG.';
            showToast('Nenhum jogo visível neste perfil GOG.', 'warning');
            return;
          }

          computeImportPreviewStats(gamesList);
          storeSyncStatusMsg.value = `✓ ${gamesList.length} jogos carregados do perfil público GOG! Revise abaixo e clique em Importar.`;
          showToast(`🎮 ${gamesList.length} jogos encontrados na GOG!`, 'success');
          nextTick(() => refreshLucideIcons());
        } catch (err) {
          console.error('[GogSync] Erro:', err);
          storeSyncNeedsDeploy.value = Boolean(err && err.isNotDeployed);
          storeSyncErrorMsg.value = storeSyncNeedsDeploy.value
            ? 'O proxy store-proxy ainda não foi publicado no Supabase. Use a opção acima ("Importar da GOG por Arquivo Salvo .JSON/.HTML") para importar agora mesmo sem proxy, ou publique a função:'
            : (err.message || 'Não foi possível consultar o perfil público da GOG.');
          showToast(storeSyncNeedsDeploy.value ? 'Proxy store-proxy não publicado — use o botão .JSON/.HTML da GOG acima!' : storeSyncErrorMsg.value, 'error');
        } finally {
          isStoreSyncLoading.value = false;
          storeSyncLoadingText.value = '';
        }
      };

      const buildSteamCdnCover = (appId) => {
        const cleanId = String(appId || '').replace(/[^0-9]/g, '');
        if (!cleanId) return '';
        return `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${cleanId}/library_600x900_2x.jpg`;
      };

      const computeImportPreviewStats = (rawItems) => {
        const existingKeys = new Set(
          (collectionGames.value || []).map(g => `${normalizeCollectionTitleKey(g.title)}::${normalizeCollectionTitleKey(g.platform || 'PC')}`)
        );
        const batchKeys = new Set();
        let duplicates = 0;
        const preview = [];

        rawItems.forEach(item => {
          const title = String(item.title || '').trim();
          if (!title) return;
          const platform = String(item.platform || collectionImportDefaultPlatform.value || 'PC').trim();
          const store = String(item.store !== undefined ? item.store : (collectionImportDefaultStore.value || '')).trim();
          const key = `${normalizeCollectionTitleKey(title)}::${normalizeCollectionTitleKey(platform)}`;
          const isDup = existingKeys.has(key) || batchKeys.has(key);
          if (isDup) duplicates++;
          batchKeys.add(key);

          preview.push({
            title,
            platform,
            store,
            coverUrl: String(item.coverUrl || '').trim(),
            externalId: String(item.externalId || '').trim(),
            isDuplicate: isDup
          });
        });

        collectionImportPreview.value = preview;
        collectionImportStats.value = {
          totalParsed: preview.length,
          duplicates,
          newCount: preview.length - duplicates
        };
      };

      const parseCollectionPlainText = (text) => {
        const lines = String(text || '').split(/\r?\n/);
        const results = [];
        lines.forEach(rawLine => {
          let line = rawLine.trim();
          if (!line) return;
          // Remove marcadores comuns de lista ("1. ", "1) ", "- ", "* ", "• ")
          line = line.replace(/^\s*(?:\d+[\.\)\-]\s*|[-*•▪▸]\s+)/, '').trim();
          if (!line) return;

          // Suporte opcional a "Título | Plataforma | Loja" ou "Título ; Plataforma ; Loja"
          if (line.includes('|') || line.includes('\t')) {
            const parts = line.split(/\||\t/).map(p => p.trim()).filter(Boolean);
            results.push({
              title: parts[0] || '',
              platform: parts[1] || collectionImportDefaultPlatform.value || 'PC',
              store: parts[2] !== undefined ? parts[2] : (collectionImportDefaultStore.value || ''),
              coverUrl: ''
            });
          } else {
            results.push({
              title: line,
              platform: collectionImportDefaultPlatform.value || 'PC',
              store: collectionImportDefaultStore.value || '',
              coverUrl: ''
            });
          }
        });
        return results;
      };

      const parseCollectionCsvContent = (csvText) => {
        const parsedRaw = StorageService && StorageService.parseCsvRaw
          ? StorageService.parseCsvRaw(csvText)
          : { records: csvText.split(/\r?\n/).map(l => l.split(',')) };
        const records = parsedRaw.records || [];
        if (records.length === 0) return [];

        const firstRow = records[0].map(c => String(c || '').toLowerCase().trim());
        const findCol = (matchers) => firstRow.findIndex(col => matchers.some(m => col === m || col.includes(m)));

        const idxTitle = findCol(['title', 'name', 'game', 'jogo', 'título', 'titulo', 'app_title']);
        const idxPlatform = findCol(['platform', 'plataforma', 'console', 'system', 'sistema']);
        const idxStore = findCol(['store', 'source', 'loja', 'launcher', 'library', 'plugin']);
        const idxCover = findCol(['cover', 'image', 'thumb', 'art', 'capa', 'poster']);
        const idxAppId = findCol(['appid', 'steam_appid', 'steamid', 'steam id', 'gameid']);

        const hasHeader = idxTitle !== -1 || idxPlatform !== -1 || idxStore !== -1;
        const startIdx = hasHeader ? 1 : 0;
        const titleCol = idxTitle !== -1 ? idxTitle : 0;

        const items = [];
        for (let i = startIdx; i < records.length; i++) {
          const row = records[i];
          if (!row || row.length === 0) continue;
          const title = String(row[titleCol] || '').trim();
          if (!title) continue;
          const platform = (idxPlatform !== -1 && row[idxPlatform]) ? String(row[idxPlatform]).trim() : (collectionImportDefaultPlatform.value || 'PC');
          const store = (idxStore !== -1 && row[idxStore]) ? String(row[idxStore]).trim() : (collectionImportDefaultStore.value || '');
          const extId = (idxAppId !== -1 && row[idxAppId]) ? String(row[idxAppId]).trim() : '';
          let coverUrl = (idxCover !== -1 && row[idxCover] && String(row[idxCover]).trim().startsWith('http')) ? String(row[idxCover]).trim() : '';
          if (!coverUrl && extId && (store.toLowerCase().includes('steam') || /^\d{4,8}$/.test(extId))) {
            coverUrl = buildSteamCdnCover(extId);
          }
          items.push({ title, platform, store, coverUrl, externalId: extId });
        }
        return items;
      };

      const normalizeGogCoverUrl = (rawImg) => {
        const img = String(rawImg || '').trim();
        if (!img) return '';
        let url = img;
        if (url.startsWith('//')) url = 'https:' + url;
        else if (!url.startsWith('http://') && !url.startsWith('https://')) {
          url = `https://images.gog-statics.com/${url.replace(/^\/+/, '')}`;
        }
        // URLs da GOG em getFilteredProducts frequentemente vêm sem extensão .jpg
        if (url.includes('gog-statics.com') && !/\.(jpg|jpeg|png|webp)(\?|$)/i.test(url)) {
          url += '_product_tile_256.jpg';
        }
        return url;
      };

      const parseCollectionJsonContent = (jsonText) => {
        const data = JSON.parse(jsonText);
        let arr = [];
        let isGogFormat = false;
        if (Array.isArray(data)) arr = data;
        else if (data && Array.isArray(data.collection)) arr = data.collection;
        else if (data && Array.isArray(data.games)) arr = data.games;
        else if (data && Array.isArray(data.library)) arr = data.library;
        else if (data && Array.isArray(data.items)) arr = data.items;
        else if (data && data.response && Array.isArray(data.response.games)) arr = data.response.games; // Steam GetOwnedGames JSON
        else if (data && Array.isArray(data.products)) { arr = data.products; isGogFormat = true; } // GOG getFilteredProducts JSON!
        else if (data && data._embedded && Array.isArray(data._embedded.items)) {
          arr = data._embedded.items.map(r => (r && r.game) ? r.game : r).filter(Boolean);
          isGogFormat = true; // GOG public games/stats JSON!
        }

        const items = [];
        arr.forEach(entry => {
          if (typeof entry === 'string') {
            items.push({ title: entry.trim() });
            return;
          }
          if (!entry || typeof entry !== 'object') return;
          const title = String(entry.title || entry.name || entry.app_title || entry.Name || entry.Title || '').trim();
          if (!title) return;

          let platform = entry.platform || entry.Platform || (Array.isArray(entry.platforms) ? entry.platforms[0] : '') || (Array.isArray(entry.Platforms) ? entry.Platforms[0] : '');
          if (platform && typeof platform === 'object') platform = platform.name || platform.Name || '';
          platform = String(platform || (isGogFormat ? 'PC' : collectionImportDefaultPlatform.value) || 'PC').trim();

          let store = entry.store || entry.source || entry.Source || entry.runner || entry.library || (isGogFormat ? 'GOG' : '');
          if (store && typeof store === 'object') store = store.name || store.Name || '';
          store = String(store || collectionImportDefaultStore.value || '').trim();
          if (store.toLowerCase() === 'legendary' || store.toLowerCase() === 'epic') store = 'Epic Games';
          else if (store.toLowerCase() === 'gog') store = 'GOG';
          else if (store.toLowerCase() === 'steam') store = 'Steam';

          const appId = entry.appid || entry.steam_appid || (isGogFormat ? entry.id : '') || entry.externalId || '';
          let coverUrl = String(entry.coverUrl || entry.cover || entry.art_cover || entry.art_square || entry.image || '').trim();
          if (isGogFormat || (coverUrl && coverUrl.includes('gog-statics.com'))) {
            coverUrl = normalizeGogCoverUrl(coverUrl);
          } else if (!coverUrl && appId && /^\d+$/.test(String(appId))) {
            coverUrl = buildSteamCdnCover(appId);
          }

          items.push({
            title,
            platform,
            store,
            coverUrl: coverUrl.startsWith('http') ? coverUrl : '',
            externalId: appId ? String(appId) : ''
          });
        });
        return items;
      };

      const refreshCollectionTextPreview = () => {
        if (collectionImportMode.value !== 'text') return;
        const text = (collectionImportText.value || '').trim();
        if (!text) {
          collectionImportPreview.value = [];
          collectionImportStats.value = { totalParsed: 0, duplicates: 0, newCount: 0 };
          return;
        }
        try {
          if (text.startsWith('{') || text.startsWith('[')) {
            computeImportPreviewStats(parseCollectionJsonContent(text));
            return;
          }
        } catch (e) {}
        computeImportPreviewStats(parseCollectionPlainText(text));
      };

      watch([collectionImportText, collectionImportDefaultPlatform, collectionImportDefaultStore], () => {
        if (isCollectionImportOpen.value && collectionImportMode.value === 'text') {
          refreshCollectionTextPreview();
        }
      });

      const parseCollectionHtmlContent = (htmlText) => {
        const raw = String(htmlText || '');
        if (!raw.trim()) return [];

        const items = [];
        const seenAppIds = new Set();
        const addSteamItem = (appId, title) => {
          const cleanId = String(appId || '').replace(/[^0-9]/g, '');
          const cleanTitle = String(title || '').replace(/\s+/g, ' ').trim();
          if (!cleanId || !cleanTitle || seenAppIds.has(cleanId)) return;
          seenAppIds.add(cleanId);
          items.push({
            title: cleanTitle,
            platform: 'PC',
            store: 'Steam',
            externalId: cleanId,
            coverUrl: buildSteamCdnCover(cleanId)
          });
        };

        let doc = null;
        if (typeof DOMParser !== 'undefined') {
          try {
            doc = new DOMParser().parseFromString(raw, 'text/html');
          } catch (e) {}
        }

        // 1. Página oficial da Steam salva (steamcommunity.com/my/games/?tab=all) -> data-profile-gameslist
        if (doc) {
          const cfgEl = doc.querySelector('#gameslist_config[data-profile-gameslist], [data-profile-gameslist]');
          if (cfgEl) {
            const attrJson = cfgEl.getAttribute('data-profile-gameslist');
            if (attrJson) {
              try {
                const parsed = JSON.parse(attrJson);
                const list = Array.isArray(parsed?.rgGames) ? parsed.rgGames : (Array.isArray(parsed?.games) ? parsed.games : []);
                list.forEach(g => {
                  if (g && g.appid && g.name) addSteamItem(g.appid, g.name);
                });
              } catch (e) {}
            }
          }
        }

        // 1B. Fallback: script inline `var rgGames = [...]` em páginas salvas da Steam
        if (items.length === 0) {
          const rgMatch = raw.match(/var\s+rgGames\s*=\s*(\[[\s\S]*?\]);/i);
          if (rgMatch && rgMatch[1]) {
            try {
              const list = JSON.parse(rgMatch[1]);
              if (Array.isArray(list)) {
                list.forEach(g => {
                  if (g && g.appid && g.name) addSteamItem(g.appid, g.name);
                });
              }
            } catch (e) {}
          }
        }

        // 2. Página da Calculadora do SteamDB salva (steamdb.info/calculator/...#games) -> tr[data-appid]
        if (items.length === 0 && doc) {
          const rows = doc.querySelectorAll('tr[data-appid]');
          rows.forEach(tr => {
            const appId = tr.getAttribute('data-appid');
            if (!appId) return;
            let title = '';
            const primaryLinks = tr.querySelectorAll('a.b, td a[href*="/app/"]');
            for (const a of primaryLinks) {
              const clone = a.cloneNode(true);
              clone.querySelectorAll('span.cat, span.label, small, .subinfo').forEach(el => el.remove());
              const txt = (clone.textContent || '').replace(/\s+/g, ' ').trim();
              if (txt && txt.length >= 2 && !/^\d+$/.test(txt) && !/^store$/i.test(txt)) {
                title = txt;
                break;
              }
            }
            if (!title) {
              title = tr.getAttribute('data-name') || '';
            }
            if (title) addSteamItem(appId, title);
          });
        }

        // 2B. Página da GOG salva (gog.com/en/account ou gog.com/u/.../games)
        if (items.length === 0) {
          const isGogHtml = raw.toLowerCase().includes('gog.com') || raw.includes('gog-statics.com') || raw.includes('product-title__text');
          if (isGogHtml) {
            const seenGog = new Set();
            const addGogItem = (id, title, img) => {
              const cleanTitle = String(title || '').replace(/\s+/g, ' ').trim();
              if (!cleanTitle || cleanTitle.length < 2) return;
              const dedupe = normalizeCollectionTitleKey(cleanTitle);
              if (seenGog.has(dedupe)) return;
              seenGog.add(dedupe);
              items.push({
                title: cleanTitle,
                platform: 'PC',
                store: 'GOG',
                externalId: id ? String(id) : '',
                coverUrl: normalizeGogCoverUrl(img || '')
              });
            };

            // Tenta JSON inline de accountProducts / products em páginas GOG salvas
            const gogJsonMatches = raw.match(/"products"\s*:\s*(\[\s*\{[\s\S]*?\}\s*\])/i);
            if (gogJsonMatches && gogJsonMatches[1]) {
              try {
                const prods = JSON.parse(gogJsonMatches[1]);
                if (Array.isArray(prods)) {
                  prods.forEach(p => {
                    if (p && p.title) addGogItem(p.id, p.title, p.image || '');
                  });
                }
              } catch (e) {}
            }

            // Fallback DOM para página GOG salva via Ctrl+S (product-row / product-title__text)
            if (items.length === 0 && doc) {
              const titleNodes = doc.querySelectorAll('.product-title__text, [ng-bind="product.title"], .game-title, [data-testid="product-title"]');
              titleNodes.forEach(node => {
                const title = (node.textContent || '').trim();
                const card = node.closest('.product-row, .product-tile, .game-item, a, li');
                const imgEl = card ? card.querySelector('img') : null;
                const imgSrc = imgEl ? (imgEl.getAttribute('src') || imgEl.getAttribute('ng-src') || imgEl.getAttribute('data-src') || '') : '';
                addGogItem('', title, imgSrc);
              });
            }
          }
        }

        // 3. Fallback universal para qualquer HTML salvo da Steam ou SteamDB contendo links /app/<id>
        if (items.length === 0 && doc) {
          const anchors = doc.querySelectorAll('a[href*="/app/"]');
          const ignoredLabels = new Set(['store', 'steam', 'steamdb', 'community', 'info', 'charts', 'view', 'install', 'play', 'details', 'patchnotes', 'dlc', 'achievements']);
          anchors.forEach(a => {
            const href = a.getAttribute('href') || '';
            const m = href.match(/\/app\/(\d+)/i);
            if (!m) return;
            const appId = m[1];
            const txt = (a.textContent || '').replace(/\s+/g, ' ').trim();
            if (!txt || txt.length < 2) return;
            if (/^\d+$/.test(txt)) return;
            if (/^(?:R\$|\$|€|£)\s*[\d.,]+/.test(txt)) return;
            if (ignoredLabels.has(txt.toLowerCase())) return;
            addSteamItem(appId, txt);
          });
        }

        return items;
      };

      const handleCollectionFileUpload = (event) => {
        const file = event?.target?.files?.[0];
        if (!file) return;
        collectionImportFileName.value = file.name;
        storeSyncErrorMsg.value = '';
        storeSyncStatusMsg.value = '';
        const reader = new FileReader();
        reader.onload = (e) => {
          const content = String(e?.target?.result || '');
          try {
            const lower = file.name.toLowerCase();
            const trimmed = content.trim();
            let parsed = [];
            let sourceDesc = '';

            if (lower.endsWith('.html') || lower.endsWith('.htm') || /^<!doctype\s+html/i.test(trimmed) || /^<html[\s>]/i.test(trimmed)) {
              parsed = parseCollectionHtmlContent(content);
              sourceDesc = 'página salva da Steam / SteamDB (.HTML)';
            } else if (lower.endsWith('.json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
              parsed = parseCollectionJsonContent(content);
              sourceDesc = 'arquivo JSON';
            } else if (lower.endsWith('.csv')) {
              parsed = parseCollectionCsvContent(content);
              sourceDesc = 'arquivo CSV';
            } else {
              parsed = parseCollectionPlainText(content);
              sourceDesc = 'lista de texto';
            }

            computeImportPreviewStats(parsed);
            if (parsed.length === 0) {
              const msg = lower.endsWith('.html') || lower.endsWith('.htm')
                ? 'Nenhum jogo encontrado neste arquivo .HTML. Na Steam ou SteamDB, aguarde a lista de jogos carregar na tela antes de pressionar Ctrl+S.'
                : 'Nenhum jogo válido encontrado neste arquivo.';
              storeSyncErrorMsg.value = msg;
              showToast(msg, 'warning');
            } else {
              storeSyncStatusMsg.value = `✓ ${parsed.length} jogos extraídos de ${sourceDesc}! Revise abaixo e clique em Importar.`;
              showToast(`📚 ${parsed.length} jogos carregados do arquivo!`, 'success');
              nextTick(() => refreshLucideIcons());
            }
          } catch (err) {
            console.error('[Coleção] Erro ao ler arquivo:', err);
            storeSyncErrorMsg.value = 'Erro ao interpretar arquivo: ' + (err.message || err);
            showToast('Erro ao interpretar arquivo: ' + (err.message || err), 'error');
          }
        };
        reader.readAsText(file);
        if (event.target) event.target.value = '';
      };

      const confirmCollectionImport = () => {
        if (isPublicViewMode.value) return;
        const itemsToAdd = collectionImportPreview.value.filter(item => !collectionImportSkipDuplicates.value || !item.isDuplicate);
        if (itemsToAdd.length === 0) {
          showToast('Nenhum jogo novo para importar.', 'warning');
          return;
        }

        const nowIso = new Date().toISOString();
        const created = itemsToAdd.map((item, idx) => StorageService.sanitizeCollectionItem({
          id: `col_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
          title: item.title,
          platform: item.platform,
          store: item.store,
          coverUrl: item.coverUrl,
          externalId: item.externalId,
          addedAt: nowIso
        }));

        collectionGames.value = [...created, ...collectionGames.value];
        persistCollection();
        closeCollectionImportModal();
        showToast(`📚 ${created.length} ${created.length === 1 ? 'jogo importado' : 'jogos importados'} para sua Coleção!`, 'success');
        nextTick(() => refreshLucideIcons());
      };

      // --- Enriquecimento Automático de Capas da Coleção via IGDB ---
      const startCollectionCoverEnrich = async () => {
        if (isPublicViewMode.value || isCollectionEnrichingCovers.value) return;
        if (!window.IgdbService) {
          showToast('Serviço de capas IGDB não disponível.', 'warning');
          return;
        }
        const targets = collectionGames.value.filter(g => !g.coverUrl || !String(g.coverUrl).trim().startsWith('http'));
        if (targets.length === 0) {
          showToast('Todos os jogos da Coleção já possuem capa!', 'info');
          return;
        }

        isCollectionEnrichingCovers.value = true;
        collectionEnrichCancelRequested.value = false;
        collectionEnrichProgress.value = { done: 0, total: targets.length, updated: 0, currentTitle: '' };

        try {
          const creds = getScraperCredentials();
          for (let i = 0; i < targets.length; i++) {
            if (collectionEnrichCancelRequested.value) break;
            const item = targets[i];
            collectionEnrichProgress.value.currentTitle = item.title;
            try {
              const res = await window.IgdbService.searchGames(item.title, item.platform || 'PC', creds);
              if (res && res.length > 0 && res[0].coverUrl) {
                item.coverUrl = res[0].coverUrl;
                collectionEnrichProgress.value.updated++;
              }
            } catch (err) {
              console.warn(`[Coleção] Falha ao buscar capa de "${item.title}":`, err);
            }
            collectionEnrichProgress.value.done = i + 1;
            if ((i + 1) % 5 === 0) {
              persistCollection();
            }
            await new Promise(r => setTimeout(r, 220));
          }
          persistCollection();
          showToast(
            `✨ Busca de capas finalizada! ${collectionEnrichProgress.value.updated} ${collectionEnrichProgress.value.updated === 1 ? 'capa atualizada' : 'capas atualizadas'}.`,
            'success'
          );
        } finally {
          isCollectionEnrichingCovers.value = false;
          collectionEnrichCancelRequested.value = false;
          nextTick(() => refreshLucideIcons());
        }
      };

      const cancelCollectionCoverEnrich = () => {
        collectionEnrichCancelRequested.value = true;
      };

      // --- Roleta de Jogos ("O que jogar agora?") ---
      const rouletteEligibleGames = computed(() => {
        const list = collectionGames.value || [];
        return list.filter(item => {
          if (roulettePlatformFilter.value !== 'ALL' && (item.platform || 'PC').trim() !== roulettePlatformFilter.value) return false;
          if (rouletteStoreFilter.value !== 'ALL' && (item.store || '').trim() !== rouletteStoreFilter.value) return false;

          const st = getCollectionLibraryStatus(item);
          if (rouletteExcludeFinished.value && st === 'Zerado') return false;
          if (rouletteExcludePlaying.value && st === 'Jogando') return false;
          if (rouletteExcludeBacklog.value && st === 'Backlog') return false;
          return true;
        });
      });

      const openRouletteModal = () => {
        roulettePlatformFilter.value = collectionPlatformFilter.value;
        rouletteStoreFilter.value = collectionStoreFilter.value;
        rouletteWinner.value = null;
        rouletteCurrentItem.value = rouletteEligibleGames.value[0] || null;
        isRouletteSpinning.value = false;
        isRouletteOpen.value = true;
        nextTick(() => refreshLucideIcons());
      };

      const closeRouletteModal = () => {
        if (_rouletteTimer) {
          clearTimeout(_rouletteTimer);
          _rouletteTimer = null;
        }
        isRouletteSpinning.value = false;
        isRouletteOpen.value = false;
      };

      const spinRoulette = () => {
        if (isRouletteSpinning.value) return;
        const pool = rouletteEligibleGames.value;
        if (!pool || pool.length === 0) {
          showToast('Nenhum jogo disponível nos filtros atuais da Roleta.', 'warning');
          return;
        }

        // Evita repetir os últimos sorteados até esgotar o pool
        let candidates = pool.filter(g => !rouletteHistoryIds.value.includes(g.id));
        if (candidates.length === 0) {
          rouletteHistoryIds.value = [];
          candidates = pool;
        }
        const winner = candidates[Math.floor(Math.random() * candidates.length)];

        isRouletteSpinning.value = true;
        rouletteWinner.value = null;

        const totalSteps = pool.length === 1 ? 6 : 22;
        let step = 0;

        const tick = () => {
          step++;
          if (step >= totalSteps) {
            rouletteCurrentItem.value = winner;
            rouletteWinner.value = winner;
            rouletteHistoryIds.value.push(winner.id);
            isRouletteSpinning.value = false;
            _rouletteTimer = null;
            nextTick(() => refreshLucideIcons());
            return;
          }

          const randomPick = pool[Math.floor(Math.random() * pool.length)];
          rouletteCurrentItem.value = randomPick;

          // Desaceleração progressiva realista de roleta
          const progress = step / totalSteps;
          const delay = Math.round(45 + Math.pow(progress, 2.4) * 280);
          _rouletteTimer = setTimeout(tick, delay);
        };

        tick();
      };

      // =======================================================================
      // RETROSPECTIVA ANUAL - STORIES 9:16 REAL (1080×1920) & EXPORTAÇÃO ZIP
      // =======================================================================
      const retroAvailableYears = computed(() => {
        const set = new Set(availableYears.value || []);
        set.add(currentCalendarYear);
        return Array.from(set).sort((a, b) => b - a);
      });

      const retroYearGamesRaw = computed(() => {
        const targetYear = Number(retroYear.value);
        const finished = finishedGames.value || [];
        return finished.filter(g => Number(getGameCompletionDateInfo(g).year) === targetYear);
      });

      const getRetroGameHours = (game) => {
        if (!game) return 0;
        if (game.playtimeHours !== undefined && game.playtimeHours !== null && !isNaN(Number(game.playtimeHours))) {
          return Math.max(0, Number(game.playtimeHours));
        }
        if (game.playtime) {
          const parsed = parsePlaytimeInput(game.playtime);
          return parsed ? Math.max(0, Number(parsed.hours) || 0) : 0;
        }
        return 0;
      };

      const getRetroCompletionTimestamp = (game) => {
        if (!game) return 0;
        if (!game.isReleaseDateOnly && game.completionDate && typeof game.completionDate === 'string') {
          const s = game.completionDate.trim();
          const mIso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
          if (mIso) {
            return new Date(Number(mIso[1]), Number(mIso[2]) - 1, Number(mIso[3])).getTime();
          }
          const mBr = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
          if (mBr) {
            return new Date(Number(mBr[3]), Number(mBr[2]) - 1, Number(mBr[1])).getTime();
          }
          const parsed = Date.parse(s);
          if (!isNaN(parsed)) return parsed;
        }
        if (game.createdAt) {
          const ct = Date.parse(game.createdAt);
          if (!isNaN(ct)) return ct;
        }
        return 0;
      };

      const getRetroReleaseYear = (game) => {
        if (!game) return null;
        if (game.releaseYear && !isNaN(Number(game.releaseYear))) {
          return Number(game.releaseYear);
        }
        if (game.isReleaseDateOnly && game.completionYear && !isNaN(Number(game.completionYear))) {
          return Number(game.completionYear);
        }
        return null;
      };

      const retroSortedGames = computed(() => {
        const list = [...retroYearGamesRaw.value];
        const mode = retroSortMode.value;

        if (mode === 'chronologicalDesc') {
          return list.sort((a, b) => {
            const diff = getRetroCompletionTimestamp(b) - getRetroCompletionTimestamp(a);
            if (diff !== 0) return diff;
            return (a.title || '').localeCompare(b.title || '', 'pt-BR');
          });
        }

        if (mode === 'releaseYear') {
          return list.sort((a, b) => {
            const ryA = getRetroReleaseYear(a);
            const ryB = getRetroReleaseYear(b);
            if (ryA !== null && ryB !== null && ryA !== ryB) return ryA - ryB;
            if (ryA !== null && ryB === null) return -1;
            if (ryA === null && ryB !== null) return 1;
            const diff = getRetroCompletionTimestamp(a) - getRetroCompletionTimestamp(b);
            if (diff !== 0) return diff;
            return (a.title || '').localeCompare(b.title || '', 'pt-BR');
          });
        }

        if (mode === 'rating') {
          return list.sort((a, b) => {
            const rA = (a.rating !== null && a.rating !== undefined && a.rating !== '') ? Number(a.rating) : -1;
            const rB = (b.rating !== null && b.rating !== undefined && b.rating !== '') ? Number(b.rating) : -1;
            if (rB !== rA) return rB - rA;
            const hDiff = getRetroGameHours(b) - getRetroGameHours(a);
            if (hDiff !== 0) return hDiff;
            return (a.title || '').localeCompare(b.title || '', 'pt-BR');
          });
        }

        // Padrão: 'chronological' (Ordem em que foi zerado/lançado na lista, Jan -> Dez)
        return list.sort((a, b) => {
          const diff = getRetroCompletionTimestamp(a) - getRetroCompletionTimestamp(b);
          if (diff !== 0) return diff;
          return (a.title || '').localeCompare(b.title || '', 'pt-BR');
        });
      });

      const retroSortModeLabel = computed(() => {
        switch (retroSortMode.value) {
          case 'chronologicalDesc': return 'Mais recentes primeiro';
          case 'releaseYear': return 'Por ano de lançamento';
          case 'rating': return 'Por maior avaliação';
          default: return 'Ordem cronológica no ano';
        }
      });

      const retroStats = computed(() => {
        const list = retroYearGamesRaw.value;
        const totalGames = list.length;
        let totalHours = 0;
        let ratedSum = 0;
        let ratedCount = 0;
        let platinumCount = 0;
        let masterpieceCount = 0;
        const platformMap = {};

        list.forEach(g => {
          const hrs = getRetroGameHours(g);
          totalHours += hrs;

          const score = (g.rating !== null && g.rating !== undefined && g.rating !== '') ? Number(g.rating) : null;
          if (score !== null && !isNaN(score) && score >= 1 && score <= 11) {
            ratedSum += score;
            ratedCount++;
            if (score === 11) masterpieceCount++;
          }

          const cond = StorageService && StorageService.normalizeCompletionCondition
            ? StorageService.normalizeCompletionCondition(g.completionCondition, Boolean(g.isPlatinum))
            : (g.isPlatinum ? 'Platinado/Perfeitos' : (g.completionCondition || 'Condição Padrão'));
          if (cond === 'Platinado/Perfeitos' || g.isPlatinum) {
            platinumCount++;
          }

          const plat = (g.platform || 'PC - Computador').trim();
          if (!platformMap[plat]) {
            platformMap[plat] = { name: plat, count: 0, hours: 0 };
          }
          platformMap[plat].count++;
          platformMap[plat].hours += hrs;
        });

        const sortedPlatforms = Object.values(platformMap).sort((a, b) => b.count - a.count || b.hours - a.hours);
        const topPlatRaw = sortedPlatforms[0] || null;
        const topPlatform = topPlatRaw ? {
          name: topPlatRaw.name,
          count: topPlatRaw.count,
          hours: Math.round(topPlatRaw.hours),
          percentage: totalGames > 0 ? Math.round((topPlatRaw.count / totalGames) * 100) : 0,
          icon: getPlatformIcon(topPlatRaw.name),
          customIcon: getPlatformCustomIcon(topPlatRaw.name)
        } : {
          name: 'Nenhuma',
          count: 0,
          hours: 0,
          percentage: 0,
          icon: 'gamepad-2',
          customIcon: ''
        };

        // Top 3 maiores notas, com desempate por maior tempo de jogo
        const top3Games = [...list].sort((a, b) => {
          const rA = (a.rating !== null && a.rating !== undefined && a.rating !== '') ? Number(a.rating) : -1;
          const rB = (b.rating !== null && b.rating !== undefined && b.rating !== '') ? Number(b.rating) : -1;
          if (rB !== rA) return rB - rA;
          const hDiff = getRetroGameHours(b) - getRetroGameHours(a);
          if (hDiff !== 0) return hDiff;
          return (a.title || '').localeCompare(b.title || '', 'pt-BR');
        }).slice(0, 3);

        const roundedHours = totalHours >= 10 ? Math.round(totalHours) : Number(totalHours.toFixed(1));

        return {
          totalGames,
          totalHours: roundedHours,
          totalHoursDisplay: `${roundedHours}h`,
          totalDays: (totalHours / 24).toFixed(1),
          avgHoursPerGame: totalGames > 0 ? (totalHours / totalGames).toFixed(1) : '0.0',
          avgRating: ratedCount > 0 ? (ratedSum / ratedCount).toFixed(1) : '-',
          ratedCount,
          platinumCount,
          masterpieceCount,
          topPlatform,
          top3Games
        };
      });

      const retroSlides = computed(() => {
        const list = retroSortedGames.value;
        const total = list.length;
        const slides = [
          {
            id: 'intro',
            type: 'intro',
            label: 'Apresentação',
            filenameSuffix: 'capa'
          },
          {
            id: 'stats',
            type: 'stats',
            label: 'Resumo & Top 3',
            filenameSuffix: 'estatisticas'
          }
        ];

        if (total > 0) {
          const useDouble = total > 16;
          const maxPerPage = useDouble ? 12 : 8;
          const numPages = Math.max(1, Math.ceil(total / maxPerPage));
          const baseSize = Math.floor(total / numPages);
          const remainder = total % numPages;

          let cursor = 0;
          for (let p = 0; p < numPages; p++) {
            const size = baseSize + (p < remainder ? 1 : 0);
            const slice = list.slice(cursor, cursor + size);
            slides.push({
              id: `list-${p + 1}`,
              type: 'list',
              label: numPages > 1 ? `Lista ${p + 1}/${numPages}` : 'Lista de Jogos',
              filenameSuffix: numPages > 1 ? `jogos_parte${p + 1}` : 'jogos',
              layout: useDouble ? 'double' : 'single',
              pageIndex: p + 1,
              totalPages: numPages,
              startNumber: cursor + 1,
              items: slice
            });
            cursor += size;
          }
        }

        return slides;
      });

      const currentRetroSlide = computed(() => {
        const slides = retroSlides.value;
        if (!slides || slides.length === 0) return null;
        const safeIdx = Math.max(0, Math.min(retroSlideIndex.value, slides.length - 1));
        return slides[safeIdx];
      });

      const retroUserDisplayName = computed(() => {
        const p = userProfile.value || {};
        return (p.name && p.name.trim() && p.name.trim().toLowerCase() !== 'jogador')
          ? p.name.trim()
          : ((p.nickname && p.nickname.trim()) || 'Gamer');
      });

      const retroIntroHeadlineParts = computed(() => {
        const name = retroUserDisplayName.value;
        const yearNum = Number(retroYear.value);
        if (yearNum === currentCalendarYear) {
          return {
            prefix: 'Esse foi o ano de ',
            name,
            suffix: ' até hoje'
          };
        }
        return {
          prefix: 'Assim foi o ano de ',
          name,
          suffix: ` em ${yearNum}`
        };
      });

      const retroAmbientCovers = computed(() => {
        const src = retroYearGamesRaw.value.filter(g => g && g.coverUrl);
        if (src.length === 0) return [];
        const picked = [];
        for (let i = 0; i < 12; i++) {
          picked.push(src[i % src.length]);
        }
        return picked;
      });

      const retroFeaturedStripCovers = computed(() => {
        const top = retroStats.value.top3Games || [];
        const others = retroYearGamesRaw.value.filter(g => !top.some(t => t.id === g.id));
        return [...top, ...others].slice(0, 5);
      });

      const getRetroCover = (game) => {
        if (!game) return '';
        const key = game.id || game.coverUrl || game.title;
        if (retroCoverMap.value[key]) return retroCoverMap.value[key];
        if (snapshotCoverMap.value[key]) return snapshotCoverMap.value[key];
        if (game.coverUrl) return game.coverUrl;
        return window.PlaceholderGenerator ? window.PlaceholderGenerator.generate(game.title || 'Jogo', game.platform || 'PC') : '';
      };

      const getRetroAvatar = () => {
        if (retroCoverMap.value['__avatar__']) return retroCoverMap.value['__avatar__'];
        if (snapshotCoverMap.value['__avatar__']) return snapshotCoverMap.value['__avatar__'];
        return userProfile.value?.avatarUrl || '';
      };

      const getRetroRatingBadgeClass = (rating) => {
        if (rating === null || rating === undefined || rating === '') return 'is-none';
        const r = Number(rating);
        if (r === 11) return 'is-11';
        if (r >= 8) return 'is-high';
        if (r >= 5) return 'is-mid';
        return 'is-low';
      };

      const getRetroConditionBadge = (game) => {
        const cond = StorageService && StorageService.normalizeCompletionCondition
          ? StorageService.normalizeCompletionCondition(game?.completionCondition, Boolean(game?.isPlatinum))
          : (game?.isPlatinum ? 'Platinado/Perfeitos' : (game?.completionCondition || 'Condição Padrão'));

        if (cond === 'Platinado/Perfeitos') {
          return { label: 'Platinado / Perfeitos', shortLabel: 'Platinado', cssClass: 'retro-cond-platinum' };
        }
        if (cond === 'Condição Reduzida') {
          return { label: 'Condição Reduzida', shortLabel: 'Reduzida', cssClass: 'retro-cond-reduced' };
        }
        if (cond === 'Jogo sem fim') {
          return { label: 'Jogo Sem Fim', shortLabel: 'Sem Fim', cssClass: 'retro-cond-endless' };
        }
        return { label: 'Condição Padrão', shortLabel: 'Padrão', cssClass: 'retro-cond-standard' };
      };

      const formatRetroGameHours = (game) => {
        const hrs = getRetroGameHours(game);
        if (hrs <= 0) return 'Tempo n/d';
        return hrs >= 10 ? `${Math.round(hrs)}h` : `${Number(hrs.toFixed(1))}h`;
      };

      const preloadRetroImages = async () => {
        if (!window.ImageService) return;
        isPreloadingRetroCovers.value = true;
        try {
          const listToPreload = [...retroYearGamesRaw.value];
          if (userProfile.value && userProfile.value.avatarUrl) {
            listToPreload.push({
              id: '__avatar__',
              title: retroUserDisplayName.value,
              platform: 'PC',
              coverUrl: userProfile.value.avatarUrl
            });
          }

          const map = await window.ImageService.preloadCovers(listToPreload, (done, total) => {
            if (isRetroGenerating.value) {
              retroProgressText.value = `Preparando capas (${done}/${total})...`;
            }
          });
          retroCoverMap.value = {
            ...retroCoverMap.value,
            ...map
          };
        } catch (err) {
          console.warn('Erro ao pré-carregar capas da Retrospectiva:', err);
        } finally {
          isPreloadingRetroCovers.value = false;
        }
      };

      const updateRetroPreviewScale = () => {
        if (!isRetrospectivaOpen.value || typeof document === 'undefined') return;
        const stage = document.getElementById('retro-preview-stage');
        if (!stage) return;
        const availableWidth = Math.max(240, stage.clientWidth - (isMobileMode.value ? 8 : 96));
        const maxHeight = typeof window !== 'undefined'
          ? Math.max(380, window.innerHeight * (isMobileMode.value ? 0.56 : 0.62))
          : 560;
        const scaleW = availableWidth / 1080;
        const scaleH = maxHeight / 1920;
        const scale = Math.max(0.18, Math.min(0.46, scaleW, scaleH));
        retroPreviewScale.value = Number(scale.toFixed(4));
      };

      const isRetroFeedComposerOpen = ref(false);
      const retroFeedCaption = ref('');
      const isPublishingRetroToFeed = ref(false);
      const expandedRetroPostIds = ref({});

      const toggleRetroPostGamesExpanded = (postId) => {
        if (!postId) return;
        expandedRetroPostIds.value = {
          ...expandedRetroPostIds.value,
          [postId]: !expandedRetroPostIds.value[postId]
        };
      };

      const openRetroFeedComposer = () => {
        if (isPublicViewMode.value) return;
        if (!cloudUser.value) {
          showToast('Entre na sua conta na nuvem para publicar sua Retrospectiva na Atividade.', 'info');
          openCloudModal('login');
          return;
        }
        if (!retroFeedCaption.value.trim()) {
          retroFeedCaption.value = `Minha Retrospectiva Gamer ${retroYear.value} no Nota 11! 🏆🎮`;
        }
        isRetroFeedComposerOpen.value = !isRetroFeedComposerOpen.value;
        nextTick(() => refreshLucideIcons());
      };

      const publishRetrospectivaToFeed = async () => {
        if (isPublicViewMode.value || isPublishingRetroToFeed.value) return;
        if (!cloudUser.value) {
          showToast('Entre na sua conta na nuvem para publicar na Atividade.', 'info');
          openCloudModal('login');
          return;
        }
        if (!window.FeedService || retroYearGamesRaw.value.length === 0) return;

        isPublishingRetroToFeed.value = true;
        try {
          await syncSocialProfileQuietly();
          const st = retroStats.value;
          const retroMeta = {
            year: Number(retroYear.value),
            theme: retroTheme.value,
            totalGames: st.totalGames,
            totalHoursDisplay: st.totalHoursDisplay,
            topPlatform: st.topPlatform ? st.topPlatform.name : '',
            masterpieceCount: st.masterpieceCount,
            platinumCount: st.platinumCount,
            avgRating: st.avgRating,
            top3: (st.top3Games || []).map(g => ({
              title: g.title,
              platform: g.platform,
              rating: g.rating,
              playtime: g.playtime,
              completionCondition: g.completionCondition,
              isPlatinum: g.isPlatinum,
              coverUrl: g.coverUrl
            })),
            games: (retroSortedGames.value || []).map(g => ({
              title: g.title,
              platform: g.platform,
              rating: g.rating,
              playtime: g.playtime,
              completionCondition: g.completionCondition,
              isPlatinum: g.isPlatinum,
              coverUrl: g.coverUrl
            }))
          };

          const caption = (retroFeedCaption.value || '').trim() || `Minha Retrospectiva Gamer ${retroYear.value} no Nota 11!`;
          const created = await window.FeedService.createPost({
            userId: cloudUser.value.id,
            type: 'post',
            content: caption,
            retroMeta
          });

          if (created && created.id) {
            const ownPost = {
              ...created,
              author: {
                user_id: cloudUser.value.id,
                handle: window.FeedService.normalizeHandle(userProfile.value.nickname || userProfile.value.name || ''),
                display_name: userProfile.value.name || userProfile.value.nickname || 'Jogador',
                avatar_url: userProfile.value.avatarUrl || ''
              },
              likesCount: 0,
              likedByMe: false
            };
            activityPosts.value = [ownPost, ...activityPosts.value.filter(p => p.id !== created.id)];
          }

          isRetroFeedComposerOpen.value = false;
          retroFeedCaption.value = '';
          isRetrospectivaOpen.value = false;
          showToast(`Retrospectiva ${retroYear.value} publicada na Atividade! ★`, 'gold');
          setActivePage('activity');
        } catch (err) {
          showToast(err.message || 'Falha ao publicar Retrospectiva na Atividade.', 'error');
        } finally {
          isPublishingRetroToFeed.value = false;
          nextTick(() => refreshLucideIcons());
        }
      };

      const openRetrospectivaModal = (year = null) => {
        if (isPublicViewMode.value) {
          showToast('A Retrospectiva é individual de cada jogador e só aparece quando ele escolhe publicá-la na Atividade.', 'info');
          return;
        }
        closeAllModals();
        isRetroFeedComposerOpen.value = false;
        retroFeedCaption.value = '';
        if (year && !isNaN(Number(year))) {
          retroYear.value = Number(year);
        } else {
          // Escolhe o ano atual se tiver jogos, senão o ano mais recente com jogos
          const currentCount = getYearGameCount(currentCalendarYear);
          if (currentCount > 0) {
            retroYear.value = currentCalendarYear;
          } else if (availableYears.value && availableYears.value.length > 0) {
            retroYear.value = Number(availableYears.value[0]);
          } else {
            retroYear.value = currentCalendarYear;
          }
        }
        retroSlideIndex.value = 0;
        retroProgressText.value = '';
        isRetrospectivaOpen.value = true;
        nextTick(() => {
          refreshLucideIcons();
          updateRetroPreviewScale();
          setTimeout(updateRetroPreviewScale, 120);
          preloadRetroImages().then(() => nextTick(() => {
            refreshLucideIcons();
            updateRetroPreviewScale();
          }));
        });
      };

      const closeRetrospectivaModal = () => {
        if (isRetroGenerating.value) return;
        isRetrospectivaOpen.value = false;
      };

      const prevRetroSlide = () => {
        if (retroSlideIndex.value > 0) {
          retroSlideIndex.value--;
        } else {
          retroSlideIndex.value = Math.max(0, retroSlides.value.length - 1);
        }
        nextTick(() => refreshLucideIcons());
      };

      const nextRetroSlide = () => {
        if (retroSlideIndex.value < retroSlides.value.length - 1) {
          retroSlideIndex.value++;
        } else {
          retroSlideIndex.value = 0;
        }
        nextTick(() => refreshLucideIcons());
      };

      const goToRetroSlide = (idx) => {
        if (idx >= 0 && idx < retroSlides.value.length) {
          retroSlideIndex.value = idx;
          nextTick(() => refreshLucideIcons());
        }
      };

      const onRetroTouchStart = (e) => {
        if (e && e.touches && e.touches.length > 0) {
          retroTouchStartX.value = e.touches[0].clientX;
        }
      };

      const onRetroTouchEnd = (e) => {
        if (!e || !e.changedTouches || e.changedTouches.length === 0) return;
        const deltaX = e.changedTouches[0].clientX - retroTouchStartX.value;
        if (Math.abs(deltaX) > 45) {
          if (deltaX < 0) nextRetroSlide();
          else prevRetroSlide();
        }
      };

      watch([retroYear, retroSortMode, retroTheme], () => {
        if (retroSlideIndex.value >= retroSlides.value.length) {
          retroSlideIndex.value = 0;
        }
        if (isRetrospectivaOpen.value) {
          nextTick(() => {
            refreshLucideIcons();
            updateRetroPreviewScale();
            preloadRetroImages().then(() => nextTick(() => refreshLucideIcons()));
          });
        }
      });

      // Gerador ZIP puro em JavaScript (PKZIP método STORE - sem dependência externa, ideal para PNGs já comprimidos)
      const buildUncompressedZipBlob = (entries) => {
        const crcTable = new Uint32Array(256);
        for (let n = 0; n < 256; n++) {
          let c = n;
          for (let k = 0; k < 8; k++) {
            c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
          }
          crcTable[n] = c >>> 0;
        }

        const crc32 = (bytes) => {
          let c = 0xFFFFFFFF;
          for (let i = 0; i < bytes.length; i++) {
            c = crcTable[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
          }
          return (c ^ 0xFFFFFFFF) >>> 0;
        };

        const encoder = new TextEncoder();
        const localParts = [];
        const centralParts = [];
        let offset = 0;

        const now = new Date();
        const dosTime = ((now.getHours() & 0x1F) << 11) | ((now.getMinutes() & 0x3F) << 5) | ((now.getSeconds() >> 1) & 0x1F);
        const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 0x7F) << 9) | (((now.getMonth() + 1) & 0x0F) << 5) | (now.getDate() & 0x1F);

        for (const entry of entries) {
          const nameBytes = encoder.encode(entry.name);
          const dataBytes = entry.data;
          const crc = crc32(dataBytes);
          const size = dataBytes.length;

          // Local File Header (30 bytes + name)
          const lfh = new Uint8Array(30 + nameBytes.length);
          const lfv = new DataView(lfh.buffer);
          lfv.setUint32(0, 0x04034b50, true);
          lfv.setUint16(4, 20, true); // version needed
          lfv.setUint16(6, 0x0800, true); // UTF-8 flag
          lfv.setUint16(8, 0, true); // compression method: STORE
          lfv.setUint16(10, dosTime, true);
          lfv.setUint16(12, dosDate, true);
          lfv.setUint32(14, crc, true);
          lfv.setUint32(18, size, true);
          lfv.setUint32(22, size, true);
          lfv.setUint16(26, nameBytes.length, true);
          lfv.setUint16(28, 0, true);
          lfh.set(nameBytes, 30);

          localParts.push(lfh, dataBytes);

          // Central Directory Header (46 bytes + name)
          const cdh = new Uint8Array(46 + nameBytes.length);
          const cdv = new DataView(cdh.buffer);
          cdv.setUint32(0, 0x02014b50, true);
          cdv.setUint16(4, 20, true); // version made by
          cdv.setUint16(6, 20, true); // version needed
          cdv.setUint16(8, 0x0800, true); // UTF-8 flag
          cdv.setUint16(10, 0, true); // STORE
          cdv.setUint16(12, dosTime, true);
          cdv.setUint16(14, dosDate, true);
          cdv.setUint32(16, crc, true);
          cdv.setUint32(20, size, true);
          cdv.setUint32(24, size, true);
          cdv.setUint16(28, nameBytes.length, true);
          cdv.setUint16(30, 0, true);
          cdv.setUint16(32, 0, true);
          cdv.setUint16(34, 0, true);
          cdv.setUint16(36, 0, true);
          cdv.setUint32(38, 0, true);
          cdv.setUint32(42, offset, true);
          cdh.set(nameBytes, 46);

          centralParts.push(cdh);
          offset += lfh.length + size;
        }

        const centralSize = centralParts.reduce((acc, part) => acc + part.length, 0);
        const eocd = new Uint8Array(22);
        const ev = new DataView(eocd.buffer);
        ev.setUint32(0, 0x06054b50, true);
        ev.setUint16(4, 0, true);
        ev.setUint16(6, 0, true);
        ev.setUint16(8, entries.length, true);
        ev.setUint16(10, entries.length, true);
        ev.setUint32(12, centralSize, true);
        ev.setUint32(16, offset, true);
        ev.setUint16(20, 0, true);

        return new Blob([...localParts, ...centralParts, eocd], { type: 'application/zip' });
      };

      const renderCurrentRetroSlideBlob = async () => {
        const node = document.getElementById('retro-story-canvas-card');
        if (!node) throw new Error('Tela da retrospectiva não encontrada.');
        if (!window.htmlToImage) throw new Error('Motor de imagem ainda não carregado.');

        isRetroExportCapturing.value = true;
        try {
          await nextTick();
          refreshLucideIcons();

          const imgElements = Array.from(node.querySelectorAll('img'));
          await Promise.all(imgElements.map(img => {
            if (img.complete && img.naturalWidth > 0) return Promise.resolve();
            return new Promise(res => {
              img.onload = res;
              img.onerror = res;
              setTimeout(res, 2500);
            });
          }));

          await new Promise(r => setTimeout(r, 90));

          const blob = await window.htmlToImage.toBlob(node, {
            quality: 0.96,
            pixelRatio: 1, // Exato 1080×1920 nativo do Instagram Stories (máxima nitidez sem recompressão excessiva)
            width: 1080,
            height: 1920,
            cacheBust: false,
            style: {
              transform: 'none',
              margin: '0'
            }
          });

          if (!blob) throw new Error('Falha ao renderizar PNG da tela.');
          return blob;
        } finally {
          isRetroExportCapturing.value = false;
        }
      };

      const buildRetroSlideFilename = (slide, index) => {
        const num = String(index + 1).padStart(2, '0');
        const suffix = slide?.filenameSuffix || `tela${num}`;
        return `${num}_nota11_retrospectiva_${retroYear.value}_${suffix}.png`;
      };

      const triggerGenericDownload = (blob, filename) => {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.download = filename;
        link.href = url;
        link.rel = 'noopener';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => {
          try { URL.revokeObjectURL(url); } catch (e) {}
        }, 4000);
      };

      const downloadCurrentRetroSlide = async () => {
        if (!window.htmlToImage) {
          showToast('Aguarde o carregamento do motor de imagem...', 'warning');
          return;
        }
        isRetroGenerating.value = true;
        retroProgressText.value = 'Preparando capas e renderizando Story...';
        try {
          await preloadRetroImages();
          const slide = currentRetroSlide.value;
          const idx = retroSlideIndex.value;
          const blob = await renderCurrentRetroSlideBlob();
          const filename = buildRetroSlideFilename(slide, idx);
          triggerGenericDownload(blob, filename);
          showToast(`📸 Tela ${idx + 1}/${retroSlides.value.length} salva em PNG (1080×1920)!`, 'success');
        } catch (err) {
          console.error('Erro ao baixar tela da retrospectiva:', err);
          showToast('Não foi possível gerar esta tela: ' + (err.message || err), 'error');
        } finally {
          isRetroGenerating.value = false;
          retroProgressText.value = '';
        }
      };

      const shareCurrentRetroSlide = async () => {
        if (!window.htmlToImage) {
          showToast('Aguarde o carregamento do motor de imagem...', 'warning');
          return;
        }
        isRetroGenerating.value = true;
        retroProgressText.value = 'Gerando Story para compartilhar...';
        try {
          await preloadRetroImages();
          const slide = currentRetroSlide.value;
          const idx = retroSlideIndex.value;
          const blob = await renderCurrentRetroSlideBlob();
          const filename = buildRetroSlideFilename(slide, idx);

          if (typeof navigator !== 'undefined' && navigator.share && typeof File !== 'undefined') {
            const file = new File([blob], filename, { type: 'image/png' });
            if (!navigator.canShare || navigator.canShare({ files: [file] })) {
              try {
                await navigator.share({
                  files: [file],
                  title: `Retrospectiva ${retroYear.value} - Nota 11`,
                  text: `Minha Retrospectiva Gamer ${retroYear.value} no Nota 11!`
                });
                showToast('🚀 Story compartilhado!', 'success');
                return;
              } catch (shareErr) {
                if (shareErr && shareErr.name === 'AbortError') return;
              }
            }
          }

          triggerGenericDownload(blob, filename);
          showToast('📸 PNG salvo! Pronto para postar nos Stories.', 'success');
        } catch (err) {
          console.error('Erro ao compartilhar tela da retrospectiva:', err);
          showToast('Não foi possível compartilhar esta tela.', 'error');
        } finally {
          isRetroGenerating.value = false;
          retroProgressText.value = '';
        }
      };

      const downloadAllRetroSlidesZip = async () => {
        if (!window.htmlToImage) {
          showToast('Aguarde o carregamento do motor de imagem...', 'warning');
          return;
        }
        const total = retroSlides.value.length;
        if (total === 0) return;

        isRetroGenerating.value = true;
        const originalIdx = retroSlideIndex.value;
        try {
          retroProgressText.value = 'Preparando todas as capas do ano...';
          await preloadRetroImages();

          const zipEntries = [];
          for (let i = 0; i < total; i++) {
            retroSlideIndex.value = i;
            retroProgressText.value = `Renderizando tela ${i + 1} de ${total}...`;
            await nextTick();
            const blob = await renderCurrentRetroSlideBlob();
            const arrayBuffer = await blob.arrayBuffer();
            zipEntries.push({
              name: buildRetroSlideFilename(retroSlides.value[i], i),
              data: new Uint8Array(arrayBuffer)
            });
          }

          retroProgressText.value = 'Empacotando arquivo .ZIP...';
          const zipBlob = buildUncompressedZipBlob(zipEntries);
          const zipFilename = `nota11_retrospectiva_${retroYear.value}_stories.zip`;
          triggerGenericDownload(zipBlob, zipFilename);
          showToast(`🎉 Todas as ${total} telas foram baixadas em ${zipFilename}!`, 'gold');
        } catch (err) {
          console.error('Erro ao gerar ZIP da retrospectiva:', err);
          showToast('Erro ao gerar pacote de telas: ' + (err.message || err), 'error');
        } finally {
          retroSlideIndex.value = originalIdx;
          isRetroGenerating.value = false;
          retroProgressText.value = '';
          nextTick(() => refreshLucideIcons());
        }
      };

      const shareAllRetroSlidesNative = async () => {
        if (!window.htmlToImage) {
          showToast('Aguarde o carregamento do motor de imagem...', 'warning');
          return;
        }
        const total = retroSlides.value.length;
        if (total === 0) return;

        isRetroGenerating.value = true;
        const originalIdx = retroSlideIndex.value;
        try {
          retroProgressText.value = 'Preparando todas as capas do ano...';
          await preloadRetroImages();

          const files = [];
          const zipEntries = [];
          for (let i = 0; i < total; i++) {
            retroSlideIndex.value = i;
            retroProgressText.value = `Renderizando tela ${i + 1} de ${total}...`;
            await nextTick();
            const blob = await renderCurrentRetroSlideBlob();
            const fname = buildRetroSlideFilename(retroSlides.value[i], i);
            if (typeof File !== 'undefined') {
              files.push(new File([blob], fname, { type: 'image/png' }));
            }
            const ab = await blob.arrayBuffer();
            zipEntries.push({ name: fname, data: new Uint8Array(ab) });
          }

          if (files.length > 0 && typeof navigator !== 'undefined' && navigator.share && (!navigator.canShare || navigator.canShare({ files }))) {
            try {
              await navigator.share({
                files,
                title: `Retrospectiva ${retroYear.value} - Nota 11`,
                text: `Minha Retrospectiva Gamer ${retroYear.value} (${total} telas) no Nota 11!`
              });
              showToast(`🚀 Todas as ${total} telas enviadas para compartilhamento!`, 'gold');
              return;
            } catch (shareErr) {
              if (shareErr && shareErr.name === 'AbortError') return;
            }
          }

          // Fallback garantido: baixa o ZIP com todas as telas
          const zipBlob = buildUncompressedZipBlob(zipEntries);
          const zipFilename = `nota11_retrospectiva_${retroYear.value}_stories.zip`;
          triggerGenericDownload(zipBlob, zipFilename);
          showToast(`📦 Pacote ZIP com as ${total} telas salvo no aparelho!`, 'success');
        } catch (err) {
          console.error('Erro ao compartilhar todas as telas:', err);
          showToast('Não foi possível compartilhar todas juntas. Tente baixar o pacote ZIP.', 'warning');
        } finally {
          retroSlideIndex.value = originalIdx;
          isRetroGenerating.value = false;
          retroProgressText.value = '';
          nextTick(() => refreshLucideIcons());
        }
      };

      // =======================================================================
      // HOWLONGTOBEAT (HLTB) - ESTIMATIVAS DE TEMPO AUTOMÁTICAS
      // =======================================================================
      const openHltbModal = async () => {
        hltbSyncFinished.value = false;
        hltbProgressPercent.value = 0;
        hltbCurrentGameTitle.value = '';
        hltbSyncLogs.value = [];
        hltbStats.value = {
          total: hltbEligibleGames.value.length,
          processed: 0,
          updated: 0,
          skipped: 0,
          failed: 0
        };
        isHltbModalOpen.value = true;
        refreshLucideIcons();

        // Checagem em background do status do servidor
        if (window.HltbService) {
          try {
            hltbConnectionStatus.value = await window.HltbService.checkConnection();
          } catch (e) {
            hltbConnectionStatus.value = { ok: false, message: 'Servidor local não detectado.' };
          }
          refreshLucideIcons();
        }
      };

      const cancelHltbSync = () => {
        isHltbCancelled.value = true;
        isHltbSyncing.value = false;
        hltbSyncLogs.value.unshift({
          type: 'error',
          icon: '⛔',
          message: 'Sincronização interrompida pelo usuário.'
        });
        refreshLucideIcons();
      };

      const startHltbSync = async () => {
        if (!window.HltbService) {
          showToast('Serviço HLTB não carregado.', 'error');
          return;
        }

        const targets = [...hltbEligibleGames.value];
        if (targets.length === 0) {
          showToast('Nenhum jogo zerado com tempo 00:00:00 encontrado.', 'info');
          return;
        }

        // Verifica estado da conexão antes de iniciar
        const conn = await window.HltbService.checkConnection();
        hltbConnectionStatus.value = conn;

        isHltbSyncing.value = true;
        isHltbCancelled.value = false;
        hltbSyncFinished.value = false;
        hltbSyncLogs.value = [];
        hltbStats.value = {
          total: targets.length,
          processed: 0,
          updated: 0,
          skipped: 0,
          failed: 0
        };
        hltbProgressPercent.value = 0;

        if (!conn.ok) {
          hltbSyncLogs.value.push({
            type: 'info',
            icon: 'ℹ️',
            message: 'Iniciando busca (tentando portas locais 3000/3001 e proxies)...'
          });
        }

        hltbSyncLogs.value.push({
          type: 'info',
          icon: '🚀',
          message: `Iniciando estimativa para ${targets.length} jogos zerados sem tempo registrado...`
        });

        for (let i = 0; i < targets.length; i++) {
          if (isHltbCancelled.value) break;

          const game = targets[i];
          hltbCurrentGameTitle.value = game.title;

          try {
            const res = await window.HltbService.getEstimatedPlaytime(game.title, game.completionCondition);

            if (res.found && res.seconds > 0) {
              game.playtime = res.playtime;
              game.playtimeHours = res.hours;
              game.updatedAt = new Date().toISOString();
              hltbStats.value.updated++;

              hltbSyncLogs.value.unshift({
                type: 'success',
                icon: '✅',
                message: `${game.title} -> ${res.hours}h adicionadas (${res.timeType})`
              });
            } else {
              hltbStats.value.skipped++;
              hltbSyncLogs.value.unshift({
                type: 'skipped',
                icon: '⏩',
                message: `${game.title} -> ${res.reason || 'Sem registros no HLTB (mantido)'}`
              });
            }
          } catch (err) {
            console.error(`Erro ao consultar HLTB para ${game.title}:`, err);
            hltbStats.value.failed++;
            hltbSyncLogs.value.unshift({
              type: 'error',
              icon: '❌',
              message: `${game.title} -> Erro na consulta: ${err.message || 'Falha de conexão'}`
            });
          }

          hltbStats.value.processed++;
          hltbProgressPercent.value = (hltbStats.value.processed / targets.length) * 100;
          refreshLucideIcons();

          // Intervalo educado entre requisições para evitar rate limit
          if (i < targets.length - 1 && !isHltbCancelled.value) {
            await new Promise(r => setTimeout(r, 220));
          }
        }

        if (!isHltbCancelled.value) {
          isHltbSyncing.value = false;
          hltbSyncFinished.value = true;
          hltbCurrentGameTitle.value = '';

          // Salva biblioteca atualizada
          if (StorageService) {
            StorageService.saveGames(games.value);
            refreshStorageInfo();
          }

          hltbSyncLogs.value.unshift({
            type: 'info',
            icon: '🎉',
            message: `Estimativa concluída! ${hltbStats.value.updated} de ${targets.length} jogos atualizados com sucesso.`
          });

          showToast(`Estimativa HLTB concluída! ${hltbStats.value.updated} jogos atualizados.`, 'success');
          refreshLucideIcons();
        }
      };

      const fetchHltbForSingleGame = async (targetForm) => {
        if (!targetForm || !targetForm.title) {
          showToast('Informe o título do jogo antes de consultar o HLTB.', 'warning');
          return;
        }

        if (!window.HltbService) {
          showToast('Serviço HLTB não carregado.', 'error');
          return;
        }

        isHltbSingleLoading.value = true;
        try {
          const isPlat = Boolean(targetForm.isPlatinum) || targetForm.completionCondition === 'Platinado/Perfeitos';
          const condition = isPlat ? 'Platinado/Perfeitos' : (targetForm.completionCondition || 'Condição Padrão');
          const res = await window.HltbService.getEstimatedPlaytime(targetForm.title, condition);

          if (res.found && res.seconds > 0) {
            targetForm.playtime = res.playtime;
            targetForm.playtimeHours = res.hours;

            // Se for um jogo existente da biblioteca (ex: Detail modal)
            if (targetForm.id && games.value) {
              const liveGame = games.value.find(g => g.id === targetForm.id);
              if (liveGame) {
                liveGame.playtime = res.playtime;
                liveGame.playtimeHours = res.hours;
                liveGame.updatedAt = new Date().toISOString();
                if (StorageService) {
                  StorageService.saveGames(games.value);
                  refreshStorageInfo();
                }
              }
            }

            showToast(`HLTB: ${res.hours}h encontradas para "${res.gameName || targetForm.title}" (${res.timeType})`, 'success');
          } else {
            showToast(`HLTB: ${res.reason || 'Nenhum tempo encontrado.'}`, 'warning');
          }
        } catch (err) {
          console.error('HLTB single search error:', err);
          showToast('Erro ao consultar HLTB: ' + (err.message || ''), 'error');
        } finally {
          isHltbSingleLoading.value = false;
          refreshLucideIcons();
        }
      };

      // =======================================================================
      // MENU UNIFICADO DE FERRAMENTAS E DADOS
      // =======================================================================
      const toggleToolsMenu = (e) => {
        if (e && e.stopPropagation) e.stopPropagation();
        isToolsMenuOpen.value = !isToolsMenuOpen.value;
        if (isToolsMenuOpen.value) {
          isNowPlayingMenuOpen.value = false;
          refreshStorageInfo();
        }
        nextTick(() => {
          refreshLucideIcons();
        });
      };

      const closeToolsMenu = () => {
        isToolsMenuOpen.value = false;
      };

      const toggleNowPlayingMenu = (e) => {
        if (e && e.stopPropagation) e.stopPropagation();
        isNowPlayingMenuOpen.value = !isNowPlayingMenuOpen.value;
        if (isNowPlayingMenuOpen.value) {
          isToolsMenuOpen.value = false;
        }
        nextTick(() => {
          refreshLucideIcons();
        });
      };

      const closeNowPlayingMenu = () => {
        isNowPlayingMenuOpen.value = false;
      };

      // =======================================================================
      // FEED "ATIVIDADE" (SOCIAL: GLOBAL / SEGUINDO, POSTS 1000 CHARS, NOTA 11)
      // =======================================================================
      const ACTIVITY_MAX_CHARS = 1000;
      const ACTIVITY_RELEASE_MAX_CHARS = 2500;
      const activitySubTab = ref('global'); // 'global' | 'following'
      const activityPosts = ref([]);
      const isActivityLoading = ref(false);
      const isActivityLoadingMore = ref(false);
      const activityHasMore = ref(false);
      const activitySchemaMissing = ref(false);
      const activityError = ref('');

      const activityComposerText = ref('');
      const activityComposerIsRelease = ref(false);
      const activityAttachedGame = ref(null);
      const activityGameSearchQuery = ref('');
      const isActivityGamePickerOpen = ref(false);
      const isActivityPosting = ref(false);

      const pendingReleaseNote = ref(null);
      const releaseMigrationNeeded = ref(false);
      const isPublishingRelease = ref(false);
      let _releaseCheckInFlight = false;

      const followingUserIds = ref([]);
      const myFollowerIds = ref([]);
      const followersCount = ref(0);
      const followingCount = ref(0);
      const viewedProfileFollowCounts = ref({ following: 0, followers: 0 });
      const followBusyMap = ref({});

      // Modal Estilo Twitter/X de Seguidores & Seguindo
      const isFollowListModalOpen = ref(false);
      const followListModalTab = ref('following'); // 'following' | 'followers'
      const followListTargetUserId = ref('');
      const followListTargetName = ref('');
      const followListTargetHandle = ref('');
      const followListItems = ref([]);
      const isFollowListLoading = ref(false);
      const followListSearch = ref('');
      const likeBusyMap = ref({});
      const mutedUserIds = ref(window.FeedService ? window.FeedService.getMutedUserIds() : []);

      const activityUserSearch = ref('');
      const activitySuggestedUsers = ref([]);
      const isActivitySearchingUsers = ref(false);

      let _lastManualPostAt = 0;
      let _activitySearchTimer = null;
      const _recentAutoPosts = new Map(); // anti-flood: chave "type::titulo" -> timestamp

      const isCurrentUserDeveloper = computed(() => {
        if (!cloudUser.value || !window.FeedService) return false;
        if (typeof window.FeedService.isStaffAccount === 'function') {
          return window.FeedService.isStaffAccount(cloudUser.value.id);
        }
        return window.FeedService.isDeveloperAccount(cloudUser.value.id);
      });

      const isDeveloperAccount = (userId) => {
        return Boolean(window.FeedService && window.FeedService.isDeveloperAccount(userId));
      };

      const isOfficialAppPost = (post) => {
        return Boolean(post && post.type === 'release' && post.game_meta && post.game_meta.asApp === true);
      };

      const isAutoShareActivityEnabled = computed(() => {
        return !(userProfile.value && userProfile.value.autoShareActivity === false);
      });

      const activityCurrentMaxChars = computed(() => {
        return (isCurrentUserDeveloper.value && activityComposerIsRelease.value) ? ACTIVITY_RELEASE_MAX_CHARS : ACTIVITY_MAX_CHARS;
      });

      const activityCharCount = computed(() => (activityComposerText.value || '').length);
      const activityCharsRemaining = computed(() => activityCurrentMaxChars.value - activityCharCount.value);

      const visibleActivityPosts = computed(() => {
        const mutedSet = new Set(mutedUserIds.value || []);
        const list = (activityPosts.value || []).filter(p => p.type === 'release' || !mutedSet.has(p.user_id));
        if (activitySubTab.value === 'following' && cloudUser.value) {
          const allowed = new Set([...(followingUserIds.value || []), cloudUser.value.id]);
          return list.filter(p => p.type === 'release' || allowed.has(p.user_id));
        }
        return list;
      });

      const activityAttachableGames = computed(() => {
        const q = (activityGameSearchQuery.value || '').trim().toLowerCase();
        const pool = (games.value || []).filter(g => g && g.title);
        const filtered = q
          ? pool.filter(g => (g.title || '').toLowerCase().includes(q) || (g.platform || '').toLowerCase().includes(q))
          : pool;
        return filtered.slice(0, 10);
      });

      const isFollowingUser = (targetUserId) => {
        if (!targetUserId) return false;
        return (followingUserIds.value || []).includes(targetUserId);
      };

      const followsMe = (targetUserId) => {
        if (!targetUserId) return false;
        return (myFollowerIds.value || []).includes(targetUserId);
      };

      const activeProfileFollowUserId = computed(() => {
        if (isPublicViewMode.value) return publicProfileUserId.value || '';
        return cloudUser.value ? cloudUser.value.id : '';
      });

      const activeProfileFollowingCount = computed(() => {
        if (isPublicViewMode.value) return viewedProfileFollowCounts.value.following || 0;
        return followingCount.value || 0;
      });

      const activeProfileFollowersCount = computed(() => {
        if (isPublicViewMode.value) return viewedProfileFollowCounts.value.followers || 0;
        return followersCount.value || 0;
      });

      const followListModalFollowingCount = computed(() => {
        if (cloudUser.value && followListTargetUserId.value === cloudUser.value.id) {
          return followingCount.value || 0;
        }
        return viewedProfileFollowCounts.value.following || 0;
      });

      const followListModalFollowersCount = computed(() => {
        if (cloudUser.value && followListTargetUserId.value === cloudUser.value.id) {
          return followersCount.value || 0;
        }
        return viewedProfileFollowCounts.value.followers || 0;
      });

      const hydrateMissingSocialAvatars = async (userIds = []) => {
        if (!window.FeedService || typeof window.FeedService.resolveMissingAvatars !== 'function') return;
        const ids = Array.from(new Set((userIds || []).filter(Boolean)));
        if (ids.length === 0) return;

        try {
          const resolvedMap = await window.FeedService.resolveMissingAvatars(ids);
          if (!resolvedMap || resolvedMap.size === 0) return;

          if (Array.isArray(activityPosts.value) && activityPosts.value.length > 0) {
            let changedPosts = false;
            const nextPosts = activityPosts.value.map(p => {
              const av = resolvedMap.get(p.user_id);
              if (av && (!p.author || !p.author.avatar_url)) {
                changedPosts = true;
                return { ...p, author: { ...(p.author || {}), avatar_url: av } };
              }
              return p;
            });
            if (changedPosts) activityPosts.value = nextPosts;
          }

          if (Array.isArray(activitySuggestedUsers.value) && activitySuggestedUsers.value.length > 0) {
            let changedUsers = false;
            const nextUsers = activitySuggestedUsers.value.map(u => {
              const av = resolvedMap.get(u.user_id);
              if (av && !u.avatar_url) {
                changedUsers = true;
                return { ...u, avatar_url: av };
              }
              return u;
            });
            if (changedUsers) activitySuggestedUsers.value = nextUsers;
          }

          if (Array.isArray(followListItems.value) && followListItems.value.length > 0) {
            let changedFollows = false;
            const nextFollows = followListItems.value.map(u => {
              const av = resolvedMap.get(u.user_id);
              if (av && !u.avatar_url) {
                changedFollows = true;
                return { ...u, avatar_url: av };
              }
              return u;
            });
            if (changedFollows) followListItems.value = nextFollows;
          }
        } catch (e) {}
      };

      const filteredFollowListItems = computed(() => {
        const q = (followListSearch.value || '').trim().toLowerCase();
        const list = followListItems.value || [];
        if (!q) return list;
        return list.filter(u =>
          String(u.display_name || '').toLowerCase().includes(q) ||
          String(u.handle || '').toLowerCase().includes(q) ||
          String(u.bio || '').toLowerCase().includes(q)
        );
      });

      const loadViewedProfileFollowCounts = async (targetUid) => {
        if (!targetUid || !window.FeedService) {
          viewedProfileFollowCounts.value = { following: 0, followers: 0 };
          return;
        }
        try {
          const res = await window.FeedService.getFollowSummary(targetUid);
          viewedProfileFollowCounts.value = {
            following: res.followingCount || 0,
            followers: res.followersCount || 0
          };
        } catch (e) {}
      };

      const loadFollowListItems = async () => {
        if (!window.FeedService || !followListTargetUserId.value) {
          followListItems.value = [];
          return;
        }
        isFollowListLoading.value = true;
        try {
          const res = await window.FeedService.fetchFollowList(
            followListTargetUserId.value,
            followListModalTab.value,
            150
          );
          followListItems.value = res.users || [];
          const missingAvIds = followListItems.value
            .filter(u => u && u.user_id && !u.avatar_url)
            .map(u => u.user_id);
          if (missingAvIds.length > 0) {
            hydrateMissingSocialAvatars(missingAvIds);
          }
        } finally {
          isFollowListLoading.value = false;
          nextTick(() => refreshLucideIcons());
        }
      };

      const openFollowListModal = async (tab = 'following', targetUserId = null, targetName = null, targetHandle = null) => {
        const uid = targetUserId || activeProfileFollowUserId.value;
        if (!uid) {
          showToast('Entre na sua conta na nuvem para visualizar seguidores e seguindo.', 'info');
          openCloudModal();
          return;
        }
        followListTargetUserId.value = uid;
        followListTargetName.value = targetName || (isPublicViewMode.value ? (userProfile.value.name || publicProfileOwnerName.value || 'Jogador') : (userProfile.value.name || userProfile.value.nickname || 'Meu Perfil'));
        followListTargetHandle.value = targetHandle !== null ? targetHandle : (userProfile.value.nickname || '');
        followListModalTab.value = tab === 'followers' ? 'followers' : 'following';
        followListSearch.value = '';
        isFollowListModalOpen.value = true;

        if (cloudUser.value && uid === cloudUser.value.id) {
          loadActivityFollowSummary();
        } else {
          loadViewedProfileFollowCounts(uid);
        }
        await loadFollowListItems();
      };

      const setFollowListModalTab = async (tab) => {
        const nextTab = tab === 'followers' ? 'followers' : 'following';
        if (followListModalTab.value === nextTab && followListItems.value.length > 0) return;
        followListModalTab.value = nextTab;
        followListSearch.value = '';
        await loadFollowListItems();
      };

      const closeFollowListModal = () => {
        isFollowListModalOpen.value = false;
      };

      const syncSocialProfileQuietly = async (opts = {}) => {
        if (!window.FeedService || !cloudUser.value || isPublicViewMode.value) return;
        try {
          const res = await window.FeedService.syncSocialProfile(cloudUser.value, userProfile.value, opts);
          if (res && res.schemaMissing) {
            activitySchemaMissing.value = true;
          }
        } catch (e) {}
      };

      const loadActivityFollowSummary = async () => {
        if (!window.FeedService || !cloudUser.value) {
          followingUserIds.value = [];
          myFollowerIds.value = [];
          followersCount.value = 0;
          followingCount.value = 0;
          return;
        }
        try {
          const res = await window.FeedService.getFollowSummary(cloudUser.value.id);
          if (res.schemaMissing) {
            activitySchemaMissing.value = true;
            return;
          }
          followingUserIds.value = res.followingIds || [];
          myFollowerIds.value = res.followerIds || [];
          followersCount.value = res.followersCount || 0;
          followingCount.value = res.followingCount || 0;
        } catch (e) {}
      };

      const loadActivityFeed = async (reset = true) => {
        if (!window.FeedService) {
          activityError.value = 'Serviço do Feed não carregado.';
          return;
        }

        if (reset) {
          isActivityLoading.value = true;
          activityError.value = '';
        } else {
          if (isActivityLoadingMore.value || !activityHasMore.value) return;
          isActivityLoadingMore.value = true;
        }

        try {
          const beforeIso = (!reset && activityPosts.value.length > 0)
            ? activityPosts.value[activityPosts.value.length - 1].created_at
            : null;

          const res = await window.FeedService.fetchFeed({
            mode: activitySubTab.value,
            pageSize: 20,
            beforeIso,
            followingIds: followingUserIds.value,
            currentUserId: cloudUser.value ? cloudUser.value.id : null
          });

          if (res.schemaMissing) {
            activitySchemaMissing.value = true;
            activityPosts.value = [];
            activityHasMore.value = false;
            return;
          }

          activitySchemaMissing.value = false;
          if (res.error) {
            activityError.value = res.error;
          } else {
            activityError.value = '';
          }

          if (reset) {
            activityPosts.value = res.posts || [];
          } else {
            const existingIds = new Set(activityPosts.value.map(p => p.id));
            const appended = (res.posts || []).filter(p => !existingIds.has(p.id));
            activityPosts.value = [...activityPosts.value, ...appended];
          }
          activityHasMore.value = Boolean(res.hasMore);
          const missingFeedAvIds = (activityPosts.value || [])
            .filter(p => p && p.user_id && (!p.author || !p.author.avatar_url))
            .map(p => p.user_id);
          if (missingFeedAvIds.length > 0) {
            hydrateMissingSocialAvatars(missingFeedAvIds);
          }
        } finally {
          isActivityLoading.value = false;
          isActivityLoadingMore.value = false;
          nextTick(() => refreshLucideIcons());
        }
      };

      const searchActivityUsers = async (immediate = false) => {
        if (!window.FeedService) return;
        const run = async () => {
          isActivitySearchingUsers.value = true;
          try {
            const res = await window.FeedService.searchProfiles(activityUserSearch.value, 12);
            if (res.schemaMissing) {
              activitySchemaMissing.value = true;
              activitySuggestedUsers.value = [];
              return;
            }
            const myId = cloudUser.value ? cloudUser.value.id : '';
            activitySuggestedUsers.value = (res.profiles || []).filter(p => p.user_id !== myId);
            const missingSuggestedAvIds = activitySuggestedUsers.value
              .filter(p => p && p.user_id && !p.avatar_url)
              .map(p => p.user_id);
            if (missingSuggestedAvIds.length > 0) {
              hydrateMissingSocialAvatars(missingSuggestedAvIds);
            }
          } finally {
            isActivitySearchingUsers.value = false;
            nextTick(() => refreshLucideIcons());
          }
        };

        if (immediate) {
          if (_activitySearchTimer) clearTimeout(_activitySearchTimer);
          await run();
        } else {
          if (_activitySearchTimer) clearTimeout(_activitySearchTimer);
          _activitySearchTimer = setTimeout(run, 300);
        }
      };

      const publishPendingReleaseNow = async (silentAuto = false) => {
        if (!isCurrentUserDeveloper.value || !window.FeedService || isPublishingRelease.value) return;
        const rel = pendingReleaseNote.value || window.FeedService.CURRENT_RELEASE;
        if (!rel || !rel.tag) return;

        isPublishingRelease.value = true;
        try {
          await syncSocialProfileQuietly();
          const created = await window.FeedService.createPost({
            userId: cloudUser.value.id,
            type: 'release',
            content: rel.content,
            releaseTag: rel.tag,
            releaseMeta: {
              version: rel.version,
              title: rel.title
            }
          });

          pendingReleaseNote.value = null;
          releaseMigrationNeeded.value = false;

          if (created && !created.alreadyPublished) {
            const authorSnapshot = {
              user_id: cloudUser.value.id,
              handle: window.FeedService.normalizeHandle(userProfile.value.nickname || userProfile.value.name || '') || 'ranesu',
              display_name: userProfile.value.name || userProfile.value.nickname || 'Ranesu',
              avatar_url: userProfile.value.avatarUrl || '',
              bio: userProfile.value.bio || ''
            };
            const exists = activityPosts.value.some(p => p.id === created.id);
            if (!exists) {
              activityPosts.value = [
                { ...created, author: authorSnapshot, likesCount: 0, likedByMe: false },
                ...activityPosts.value
              ];
            }
            showToast(`✨ Atualização oficial "${rel.version}" publicada na Atividade!`, 'gold');
          } else if (!silentAuto) {
            showToast(`A atualização "${rel.version}" já foi publicada anteriormente.`, 'info');
          }
          nextTick(() => refreshLucideIcons());
        } catch (err) {
          if (err && err.needsReleaseMigration) {
            releaseMigrationNeeded.value = true;
            pendingReleaseNote.value = rel;
            if (!silentAuto) {
              showToast(err.message, 'warning');
            }
          } else if (!silentAuto) {
            showToast(err.message || 'Falha ao publicar atualização oficial.', 'error');
          }
        } finally {
          isPublishingRelease.value = false;
        }
      };

      const checkAndAutoPublishCurrentRelease = async () => {
        if (!isCurrentUserDeveloper.value || !window.FeedService || _releaseCheckInFlight) return;
        const rel = window.FeedService.CURRENT_RELEASE;
        if (!rel || !rel.tag) return;

        _releaseCheckInFlight = true;
        try {
          const check = await window.FeedService.hasReleaseBeenPublished(rel.tag);
          if (check.published) {
            pendingReleaseNote.value = null;
            releaseMigrationNeeded.value = false;
            return;
          }
          if (check.needsMigration) {
            pendingReleaseNote.value = rel;
            releaseMigrationNeeded.value = true;
            return;
          }
          // Schema pronto e versão ainda não postada -> publica automaticamente 1 única vez!
          pendingReleaseNote.value = rel;
          await publishPendingReleaseNow(true);
        } finally {
          _releaseCheckInFlight = false;
        }
      };

      const onOpenActivityPage = async () => {
        if (cloudUser.value) {
          await syncSocialProfileQuietly();
          await loadActivityFollowSummary();
          await checkMyBanStatus();
          await checkAndAutoPublishCurrentRelease();
          refreshPendingReportsBadge();
        }
        await Promise.all([
          loadActivityFeed(true),
          searchActivityUsers(true)
        ]);
      };

      const setActivitySubTab = async (tab) => {
        const nextTab = tab === 'following' ? 'following' : 'global';
        if (activitySubTab.value === nextTab && activityPosts.value.length > 0) return;
        activitySubTab.value = nextTab;
        if (nextTab === 'following' && cloudUser.value) {
          await loadActivityFollowSummary();
        }
        await loadActivityFeed(true);
      };

      const attachGameToActivityPost = (game) => {
        if (!game) return;
        activityAttachedGame.value = {
          id: game.id,
          title: game.title,
          platform: game.platform || '',
          genre: game.genre || '',
          coverUrl: game.coverUrl || '',
          rating: game.rating ?? null,
          completionCondition: game.completionCondition || '',
          playtime: game.playtime || '',
          isPlatinum: Boolean(game.isPlatinum),
          isReplay: Boolean(game.isReplay),
          status: game.status || ''
        };
        isActivityGamePickerOpen.value = false;
        activityGameSearchQuery.value = '';
        nextTick(() => refreshLucideIcons());
      };

      const clearAttachedActivityGame = () => {
        activityAttachedGame.value = null;
      };

      const publishManualActivityPost = async () => {
        if (isPublicViewMode.value) return;
        if (!cloudUser.value) {
          showToast('Entre na sua Conta na Nuvem para publicar na Atividade.', 'warning');
          openCloudModal();
          return;
        }
        const text = (activityComposerText.value || '').trim();
        const isOfficialReleasePost = Boolean(isCurrentUserDeveloper.value && activityComposerIsRelease.value);
        const maxAllowed = isOfficialReleasePost ? ACTIVITY_RELEASE_MAX_CHARS : ACTIVITY_MAX_CHARS;

        if (!text && !activityAttachedGame.value) {
          showToast('Escreva uma mensagem ou vincule um jogo para publicar.', 'warning');
          return;
        }
        if (text.length > maxAllowed) {
          showToast(`O post excede o limite de ${maxAllowed} caracteres.`, 'error');
          return;
        }

        // Anti-spam simples: 10s entre posts manuais
        const now = Date.now();
        if (now - _lastManualPostAt < 10000) {
          const waitSec = Math.ceil((10000 - (now - _lastManualPostAt)) / 1000);
          showToast(`Aguarde ${waitSec}s antes de enviar outro post.`, 'warning');
          return;
        }

        isActivityPosting.value = true;
        try {
          await syncSocialProfileQuietly();
          const created = await window.FeedService.createPost({
            userId: cloudUser.value.id,
            type: isOfficialReleasePost ? 'release' : 'post',
            content: text,
            game: isOfficialReleasePost ? null : activityAttachedGame.value,
            releaseMeta: isOfficialReleasePost ? { version: appVersion.value, title: `Atualização ${appVersion.value}` } : null
          });

          _lastManualPostAt = Date.now();
          const authorSnapshot = {
            user_id: cloudUser.value.id,
            handle: window.FeedService.normalizeHandle(userProfile.value.nickname || userProfile.value.name || '') || ('gamer_' + String(cloudUser.value.id).slice(0, 6)),
            display_name: userProfile.value.name || userProfile.value.nickname || 'Jogador',
            avatar_url: userProfile.value.avatarUrl || '',
            bio: userProfile.value.bio || ''
          };

          activityPosts.value = [
            {
              ...created,
              author: authorSnapshot,
              likesCount: 0,
              likedByMe: false
            },
            ...activityPosts.value
          ];

          activityComposerText.value = '';
          activityComposerIsRelease.value = false;
          activityAttachedGame.value = null;
          isActivityGamePickerOpen.value = false;
          showToast(isOfficialReleasePost ? '✨ Atualização oficial publicada na Atividade!' : 'Post publicado na Atividade!', isOfficialReleasePost ? 'gold' : 'success');
          nextTick(() => refreshLucideIcons());
        } catch (err) {
          if (err && err.schemaMissing) {
            activitySchemaMissing.value = true;
          }
          if (err && err.needsReleaseMigration) {
            releaseMigrationNeeded.value = true;
          }
          showToast(err.message || 'Erro ao publicar post.', 'error');
        } finally {
          isActivityPosting.value = false;
        }
      };

      /**
       * Publica automaticamente na Atividade quando o usuário:
       * - Zera um jogo ('finished')
       * - Adiciona/Move para Jogando ('playing')
       * - Adiciona/Move para Backlog ('backlog')
       * Nunca dispara em importação em massa nem para a aba Coleção.
       */
      const publishAutoGameActivity = async (type, game) => {
        if (isPublicViewMode.value || !cloudUser.value || !window.FeedService || !game || !game.title) return;
        if (!isAutoShareActivityEnabled.value) return;
        if (!['finished', 'playing', 'backlog'].includes(type)) return;

        // Deduplicação anti-flood (5 min para mesmo jogo + mesmo tipo de evento)
        const dedupKey = `${type}::${String(game.title || '').trim().toLowerCase()}`;
        const prevTs = _recentAutoPosts.get(dedupKey) || 0;
        if (Date.now() - prevTs < 5 * 60 * 1000) return;
        _recentAutoPosts.set(dedupKey, Date.now());

        try {
          await syncSocialProfileQuietly();
          const created = await window.FeedService.createPost({
            userId: cloudUser.value.id,
            type,
            content: '',
            game
          });

          // Se o feed já estiver carregado na memória, insere no topo sem precisar recarregar
          if (activityPosts.value.length > 0 && created) {
            const authorSnapshot = {
              user_id: cloudUser.value.id,
              handle: window.FeedService.normalizeHandle(userProfile.value.nickname || userProfile.value.name || '') || ('gamer_' + String(cloudUser.value.id).slice(0, 6)),
              display_name: userProfile.value.name || userProfile.value.nickname || 'Jogador',
              avatar_url: userProfile.value.avatarUrl || '',
              bio: userProfile.value.bio || ''
            };
            activityPosts.value = [
              { ...created, author: authorSnapshot, likesCount: 0, likedByMe: false },
              ...activityPosts.value
            ];
          }
        } catch (err) {
          // Falha silenciosa em auto-post para nunca atrapalhar o fluxo de cadastro de jogos
          console.warn('[Atividade] Auto-post ignorado:', err && err.message ? err.message : err);
        }
      };

      const toggleNota11Like = async (post) => {
        if (!post || !post.id || !window.FeedService) return;
        if (!cloudUser.value) {
          showToast('Entre na sua Conta na Nuvem para dar Nota 11 nos posts!', 'warning');
          openCloudModal();
          return;
        }
        if (likeBusyMap.value[post.id]) return;

        const prevLiked = Boolean(post.likedByMe);
        const prevCount = Number(post.likesCount || 0);
        const nextLiked = !prevLiked;

        // Atualização otimista instantânea
        post.likedByMe = nextLiked;
        post.likesCount = Math.max(0, prevCount + (nextLiked ? 1 : -1));
        likeBusyMap.value = { ...likeBusyMap.value, [post.id]: true };

        try {
          await window.FeedService.setLike(post.id, cloudUser.value.id, nextLiked);
        } catch (err) {
          // Reverte em caso de erro
          post.likedByMe = prevLiked;
          post.likesCount = prevCount;
          showToast(err.message || 'Erro ao atualizar curtida Nota 11.', 'error');
        } finally {
          const copy = { ...likeBusyMap.value };
          delete copy[post.id];
          likeBusyMap.value = copy;
        }
      };

      const toggleFollowUser = async (targetUserId, targetName = '') => {
        if (!targetUserId || !window.FeedService) return;
        if (!cloudUser.value) {
          showToast('Entre na sua Conta na Nuvem para seguir outros jogadores!', 'warning');
          openCloudModal();
          return;
        }
        if (targetUserId === cloudUser.value.id) return;
        if (followBusyMap.value[targetUserId]) return;

        const wasFollowing = isFollowingUser(targetUserId);
        const shouldFollow = !wasFollowing;

        // Otimista
        if (shouldFollow) {
          followingUserIds.value = [...followingUserIds.value, targetUserId];
          followingCount.value = followingUserIds.value.length;
          if (isPublicViewMode.value && publicProfileUserId.value === targetUserId) {
            viewedProfileFollowCounts.value = {
              ...viewedProfileFollowCounts.value,
              followers: (viewedProfileFollowCounts.value.followers || 0) + 1
            };
          }
        } else {
          followingUserIds.value = followingUserIds.value.filter(id => id !== targetUserId);
          followingCount.value = followingUserIds.value.length;
          if (isPublicViewMode.value && publicProfileUserId.value === targetUserId) {
            viewedProfileFollowCounts.value = {
              ...viewedProfileFollowCounts.value,
              followers: Math.max(0, (viewedProfileFollowCounts.value.followers || 0) - 1)
            };
          }
        }
        followBusyMap.value = { ...followBusyMap.value, [targetUserId]: true };

        try {
          await window.FeedService.setFollow(cloudUser.value.id, targetUserId, shouldFollow);
          showToast(
            shouldFollow
              ? `Você começou a seguir ${targetName || 'este jogador'}!`
              : `Você deixou de seguir ${targetName || 'este jogador'}.`,
            shouldFollow ? 'success' : 'info'
          );
          if (activitySubTab.value === 'following') {
            loadActivityFeed(true);
          }
        } catch (err) {
          // Rollback
          if (wasFollowing) {
            followingUserIds.value = [...followingUserIds.value, targetUserId];
          } else {
            followingUserIds.value = followingUserIds.value.filter(id => id !== targetUserId);
          }
          followingCount.value = followingUserIds.value.length;
          showToast(err.message || 'Falha ao atualizar seguidor.', 'error');
        } finally {
          const copy = { ...followBusyMap.value };
          delete copy[targetUserId];
          followBusyMap.value = copy;
        }
      };

      const deleteActivityPost = async (post) => {
        if (!post || !post.id || !cloudUser.value) return;
        const isOwn = post.user_id === cloudUser.value.id;
        if (!isOwn && !isCurrentUserDeveloper.value) return;
        if (!window.FeedService) return;

        if (!isOwn && isCurrentUserDeveloper.value) {
          const authorName = (post.author && post.author.display_name) || 'este usuário';
          const ok = confirm(`Moderação: apagar o post de ${authorName} da Atividade?`);
          if (!ok) return;
        }

        try {
          await window.FeedService.deletePost(post.id, cloudUser.value.id);
          activityPosts.value = activityPosts.value.filter(p => p.id !== post.id);
          moderationPosts.value = moderationPosts.value.filter(p => p.id !== post.id);
          showToast(isOwn ? 'Post removido da Atividade.' : 'Post removido pela moderação.', 'info');
        } catch (err) {
          showToast(err.message || 'Erro ao apagar post.', 'error');
        }
      };

      // =======================================================================
      // MODERAÇÃO ADMIN & DENÚNCIA DE POSTS (OPÇÃO A - 100% SQL/RLS)
      // =======================================================================
      const REPORT_REASONS = (window.FeedService && window.FeedService.REPORT_REASONS) || [
        'Spam ou propaganda',
        'Ofensa ou assédio',
        'Conteúdo impróprio',
        'Outro'
      ];

      const myBanStatus = ref({ banned: false, reason: '', bannedAt: null });

      // Modal Denunciar Post (Usuários)
      const isReportPostModalOpen = ref(false);
      const reportTargetPost = ref(null);
      const reportReason = ref(REPORT_REASONS[0]);
      const reportDetails = ref('');
      const isSubmittingReport = ref(false);

      // Painel de Moderação (Somente Admin / Moderadores)
      const OFFICIAL_APP_BADGES = (window.FeedService && window.FeedService.OFFICIAL_APP_BADGES) || [
        'Comunicado Oficial',
        'Novidade',
        'Evento',
        'Aviso'
      ];
      const isModerationPanelOpen = ref(false);
      const moderationTab = ref('reports'); // 'reports' | 'posts' | 'users' | 'banned' | 'announce'
      const isModerationLoading = ref(false);
      const moderationNeedsMigration = ref(false);
      const moderationPendingCount = ref(0);
      const moderationReports = ref([]);
      const moderationPosts = ref([]);
      const moderationUsers = ref([]);
      const moderationBanned = ref([]);
      const moderationSearch = ref('');
      const moderationBusyId = ref('');

      // Composer Institucional: Postar em nome do Nota 11 (com imagens, exclusivo admin/moderadores)
      const modAppPostTitle = ref('');
      const modAppPostBadge = ref(OFFICIAL_APP_BADGES[0]);
      const modAppPostContent = ref('');
      const modAppPostImages = ref([]);
      const modAppPostImageUrlInput = ref('');
      const isProcessingModPostImage = ref(false);
      const isPublishingModAppPost = ref(false);
      const postImageLightbox = ref(null);

      const openPostImageLightbox = (img) => {
        if (!img || !img.url) return;
        postImageLightbox.value = { url: img.url, alt: img.alt || 'Imagem do comunicado Nota 11' };
      };

      const closePostImageLightbox = () => {
        postImageLightbox.value = null;
      };

      const handleModAppPostImageUpload = async (event) => {
        if (!isCurrentUserDeveloper.value) return;
        const files = Array.from((event && event.target && event.target.files) || []);
        if (event && event.target) event.target.value = '';
        if (files.length === 0) return;

        const remaining = 4 - modAppPostImages.value.length;
        if (remaining <= 0) {
          showToast('Limite máximo de 4 imagens por post oficial do Nota 11.', 'warning');
          return;
        }

        const picked = files.slice(0, remaining);
        isProcessingModPostImage.value = true;
        try {
          for (const file of picked) {
            if (!file.type || !file.type.startsWith('image/')) {
              showToast(`Arquivo "${file.name}" não é uma imagem válida.`, 'warning');
              continue;
            }
            if (file.size > 6 * 1024 * 1024) {
              showToast(`"${file.name}" excede o limite de 6MB.`, 'error');
              continue;
            }
            const rawDataUrl = await new Promise((resolve) => {
              const reader = new FileReader();
              reader.onload = (e) => resolve(e.target.result || '');
              reader.onerror = () => resolve('');
              reader.readAsDataURL(file);
            });
            if (!rawDataUrl) continue;

            let finalUrl = rawDataUrl;
            if (window.FeedService && typeof window.FeedService.compressOfficialPostImage === 'function') {
              const compressed = await window.FeedService.compressOfficialPostImage(rawDataUrl, 1080, 175000);
              if (compressed) finalUrl = compressed;
            }
            if (finalUrl && finalUrl.length <= 185000) {
              modAppPostImages.value = [
                ...modAppPostImages.value,
                { url: finalUrl, alt: file.name.replace(/\.[^.]+$/, '').slice(0, 80) }
              ];
            } else {
              showToast(`Não foi possível otimizar "${file.name}". Tente uma imagem menor ou cole uma URL.`, 'warning');
            }
          }
        } finally {
          isProcessingModPostImage.value = false;
        }
      };

      const addModAppPostImageUrl = () => {
        if (!isCurrentUserDeveloper.value) return;
        const url = (modAppPostImageUrlInput.value || '').trim();
        if (!url) return;
        if (!/^https?:\/\/.+/i.test(url)) {
          showToast('Informe uma URL válida começando com https:// ou http://', 'warning');
          return;
        }
        if (modAppPostImages.value.length >= 4) {
          showToast('Limite máximo de 4 imagens por post oficial.', 'warning');
          return;
        }
        modAppPostImages.value = [...modAppPostImages.value, { url: url.slice(0, 800), alt: '' }];
        modAppPostImageUrlInput.value = '';
      };

      const removeModAppPostImage = (idx) => {
        modAppPostImages.value = modAppPostImages.value.filter((_, i) => i !== idx);
      };

      const publishModOfficialAppPost = async () => {
        if (!isCurrentUserDeveloper.value || !cloudUser.value || !window.FeedService || isPublishingModAppPost.value) return;

        const title = (modAppPostTitle.value || '').trim();
        const content = (modAppPostContent.value || '').trim();
        const images = modAppPostImages.value || [];

        if (!title && !content && images.length === 0) {
          showToast('Escreva uma mensagem, informe um título ou anexe ao menos uma imagem.', 'warning');
          return;
        }
        if (content.length > ACTIVITY_RELEASE_MAX_CHARS) {
          showToast(`O comunicado excede o limite de ${ACTIVITY_RELEASE_MAX_CHARS} caracteres.`, 'warning');
          return;
        }

        isPublishingModAppPost.value = true;
        try {
          const created = await window.FeedService.createPost({
            userId: cloudUser.value.id,
            type: 'release',
            content,
            officialAppMeta: {
              title,
              badgeLabel: modAppPostBadge.value || 'Comunicado Oficial',
              images
            }
          });

          if (created && created.id) {
            const officialPost = {
              ...created,
              author: {
                user_id: created.user_id,
                handle: 'nota11',
                display_name: 'Nota 11',
                avatar_url: ''
              },
              likesCount: 0,
              likedByMe: false
            };
            activityPosts.value = [officialPost, ...activityPosts.value.filter(p => p.id !== created.id)];
            moderationPosts.value = [officialPost, ...moderationPosts.value.filter(p => p.id !== created.id)];
          }

          modAppPostTitle.value = '';
          modAppPostContent.value = '';
          modAppPostImages.value = [];
          modAppPostImageUrlInput.value = '';
          modAppPostBadge.value = OFFICIAL_APP_BADGES[0];
          isModerationPanelOpen.value = false;
          showToast('Comunicado publicado em nome do Nota 11! ★', 'gold');
          setActivePage('activity');
        } catch (err) {
          showToast(err.message || 'Falha ao publicar comunicado oficial.', 'error');
        } finally {
          isPublishingModAppPost.value = false;
          nextTick(() => refreshLucideIcons());
        }
      };

      const checkMyBanStatus = async () => {
        if (!cloudUser.value || !window.FeedService || typeof window.FeedService.getMyBanStatus !== 'function') {
          myBanStatus.value = { banned: false, reason: '', bannedAt: null };
          return;
        }
        try {
          myBanStatus.value = await window.FeedService.getMyBanStatus(cloudUser.value.id);
        } catch (e) {
          myBanStatus.value = { banned: false, reason: '', bannedAt: null };
        }
      };

      const refreshPendingReportsBadge = async () => {
        if (!isCurrentUserDeveloper.value || !window.FeedService || typeof window.FeedService.getPendingReportsCount !== 'function') {
          moderationPendingCount.value = 0;
          return;
        }
        try {
          moderationPendingCount.value = await window.FeedService.getPendingReportsCount();
        } catch (e) {
          moderationPendingCount.value = 0;
        }
      };

      const openReportPostModal = (post) => {
        if (!post || !post.id) return;
        if (!cloudUser.value) {
          showToast('Entre na sua conta para denunciar um post.', 'warning');
          openCloudModal();
          return;
        }
        if (post.user_id === cloudUser.value.id) return;
        reportTargetPost.value = post;
        reportReason.value = REPORT_REASONS[0];
        reportDetails.value = '';
        isReportPostModalOpen.value = true;
        nextTick(() => refreshLucideIcons());
      };

      const closeReportPostModal = () => {
        isReportPostModalOpen.value = false;
        reportTargetPost.value = null;
        reportDetails.value = '';
      };

      const submitPostReport = async () => {
        if (!reportTargetPost.value || !window.FeedService || isSubmittingReport.value) return;
        isSubmittingReport.value = true;
        try {
          await window.FeedService.reportPost({
            post: reportTargetPost.value,
            reason: reportReason.value,
            details: reportDetails.value
          });
          showToast('Denúncia enviada! Obrigado por ajudar a manter a comunidade segura.', 'success');
          closeReportPostModal();
        } catch (err) {
          showToast(err.message || 'Erro ao enviar denúncia.', 'error');
        } finally {
          isSubmittingReport.value = false;
        }
      };

      const filteredModerationReports = computed(() => {
        const q = (moderationSearch.value || '').trim().toLowerCase();
        const list = [...(moderationReports.value || [])].sort((a, b) => {
          if (a.status === 'pending' && b.status !== 'pending') return -1;
          if (a.status !== 'pending' && b.status === 'pending') return 1;
          return new Date(b.created_at) - new Date(a.created_at);
        });
        if (!q) return list;
        return list.filter(r =>
          String(r.reason || '').toLowerCase().includes(q) ||
          String(r.details || '').toLowerCase().includes(q) ||
          String(r.post_excerpt || '').toLowerCase().includes(q) ||
          String((r.author && r.author.display_name) || '').toLowerCase().includes(q) ||
          String((r.reporter && r.reporter.display_name) || '').toLowerCase().includes(q)
        );
      });

      const filteredModerationPosts = computed(() => {
        const q = (moderationSearch.value || '').trim().toLowerCase();
        const list = moderationPosts.value || [];
        if (!q) return list;
        return list.filter(p =>
          String(p.content || '').toLowerCase().includes(q) ||
          String((p.author && p.author.display_name) || '').toLowerCase().includes(q) ||
          String((p.author && p.author.handle) || '').toLowerCase().includes(q) ||
          String((p.game_meta && p.game_meta.title) || '').toLowerCase().includes(q)
        );
      });

      const filteredModerationUsers = computed(() => {
        const q = (moderationSearch.value || '').trim().toLowerCase();
        const list = moderationUsers.value || [];
        if (!q) return list;
        return list.filter(u =>
          String(u.display_name || '').toLowerCase().includes(q) ||
          String(u.handle || '').toLowerCase().includes(q) ||
          String(u.user_id || '').toLowerCase().includes(q)
        );
      });

      const loadModerationDashboard = async () => {
        if (!isCurrentUserDeveloper.value || !window.FeedService) return;
        isModerationLoading.value = true;
        try {
          const res = await window.FeedService.fetchModerationDashboard();
          moderationNeedsMigration.value = Boolean(res.needsModerationMigration);
          moderationReports.value = res.reports || [];
          moderationBanned.value = res.bannedUsers || [];
          moderationUsers.value = res.users || [];
          moderationPosts.value = res.posts || [];
          moderationPendingCount.value = moderationReports.value.filter(r => r.status === 'pending').length;
        } catch (err) {
          showToast(err.message || 'Erro ao carregar Painel de Moderação.', 'error');
        } finally {
          isModerationLoading.value = false;
          nextTick(() => refreshLucideIcons());
        }
      };

      const openModerationPanel = async (tab = 'reports') => {
        if (!isCurrentUserDeveloper.value) return;
        closeToolsMenu();
        moderationTab.value = tab || 'reports';
        moderationSearch.value = '';
        isModerationPanelOpen.value = true;
        await loadModerationDashboard();
      };

      const closeModerationPanel = () => {
        isModerationPanelOpen.value = false;
      };

      const modDeletePost = async (postId, reportId = null) => {
        if (!isCurrentUserDeveloper.value || !postId || !window.FeedService) return;
        const ok = confirm('Remover este post permanentemente da Atividade?');
        if (!ok) return;
        moderationBusyId.value = reportId || postId;
        try {
          await window.FeedService.deletePost(postId, cloudUser.value.id);
          if (reportId) {
            await window.FeedService.updateReportStatus(reportId, 'resolved');
          }
          activityPosts.value = activityPosts.value.filter(p => p.id !== postId);
          moderationPosts.value = moderationPosts.value.filter(p => p.id !== postId);
          if (reportId) {
            moderationReports.value = moderationReports.value.map(r => r.id === reportId ? { ...r, status: 'resolved', post_id: null } : r);
          }
          moderationPendingCount.value = moderationReports.value.filter(r => r.status === 'pending').length;
          showToast('Post removido pela moderação.', 'success');
        } catch (err) {
          showToast(err.message || 'Erro ao remover post.', 'error');
        } finally {
          moderationBusyId.value = '';
        }
      };

      const modDismissReport = async (report) => {
        if (!isCurrentUserDeveloper.value || !report || !report.id || !window.FeedService) return;
        moderationBusyId.value = report.id;
        try {
          await window.FeedService.updateReportStatus(report.id, 'dismissed');
          moderationReports.value = moderationReports.value.map(r => r.id === report.id ? { ...r, status: 'dismissed' } : r);
          moderationPendingCount.value = moderationReports.value.filter(r => r.status === 'pending').length;
          showToast('Denúncia descartada.', 'info');
        } catch (err) {
          showToast(err.message || 'Erro ao descartar denúncia.', 'error');
        } finally {
          moderationBusyId.value = '';
        }
      };

      const modBanUser = async (targetUserId, displayName = '', deletePosts = true) => {
        if (!isCurrentUserDeveloper.value || !targetUserId || !window.FeedService) return;
        if (targetUserId === cloudUser.value.id) {
          showToast('Você não pode banir sua própria conta de desenvolvedor.', 'warning');
          return;
        }
        const reasonInput = prompt(
          `Motivo do banimento para "${displayName || targetUserId}" (opcional):`,
          'Violação das regras da comunidade'
        );
        if (reasonInput === null) return;

        moderationBusyId.value = targetUserId;
        try {
          const res = await window.FeedService.adminBanUser(targetUserId, reasonInput, deletePosts);
          if (deletePosts) {
            activityPosts.value = activityPosts.value.filter(p => p.user_id !== targetUserId);
          }
          const extra = res && res.deleted_posts ? ` (${res.deleted_posts} post(s) removido(s))` : '';
          showToast(`Usuário "${displayName || 'selecionado'}" banido${extra}.`, 'success');
          await loadModerationDashboard();
        } catch (err) {
          showToast(err.message || 'Erro ao banir usuário.', 'error');
        } finally {
          moderationBusyId.value = '';
        }
      };

      const modUnbanUser = async (targetUserId, displayName = '') => {
        if (!isCurrentUserDeveloper.value || !targetUserId || !window.FeedService) return;
        const ok = confirm(`Desbanir "${displayName || targetUserId}" e restaurar acesso à Atividade?`);
        if (!ok) return;

        moderationBusyId.value = targetUserId;
        try {
          await window.FeedService.adminUnbanUser(targetUserId);
          showToast(`Usuário "${displayName || 'selecionado'}" desbanido!`, 'success');
          await loadModerationDashboard();
        } catch (err) {
          showToast(err.message || 'Erro ao desbanir usuário.', 'error');
        } finally {
          moderationBusyId.value = '';
        }
      };

      const modPurgeUser = async (targetUserId, displayName = '') => {
        if (!isCurrentUserDeveloper.value || !targetUserId || !window.FeedService) return;
        if (targetUserId === cloudUser.value.id) {
          showToast('Você não pode limpar sua própria conta de desenvolvedor.', 'warning');
          return;
        }
        const ok = confirm(
          `ATENÇÃO: Isso vai APAGAR PERMANENTEMENTE todos os dados de "${displayName || targetUserId}" no Nota 11 (posts, curtidas, seguidores, perfil social e biblioteca na nuvem) e bloquear o usuário.\n\nDeseja continuar?`
        );
        if (!ok) return;

        const reasonInput = prompt('Motivo da remoção da conta:', 'Conta removida pela moderação');
        if (reasonInput === null) return;

        moderationBusyId.value = targetUserId;
        try {
          await window.FeedService.adminPurgeUserData(targetUserId, reasonInput);
          activityPosts.value = activityPosts.value.filter(p => p.user_id !== targetUserId);
          activitySuggestedUsers.value = activitySuggestedUsers.value.filter(u => u.user_id !== targetUserId);
          showToast(`Dados da conta "${displayName || targetUserId}" removidos e conta bloqueada.`, 'success');
          await loadModerationDashboard();
        } catch (err) {
          showToast(err.message || 'Erro ao limpar conta.', 'error');
        } finally {
          moderationBusyId.value = '';
        }
      };

      const muteActivityUser = (userId, displayName = '') => {
        if (!userId || (cloudUser.value && userId === cloudUser.value.id)) return;
        const next = window.FeedService
          ? window.FeedService.setMutedUserIds([...(mutedUserIds.value || []), userId])
          : [...(mutedUserIds.value || []), userId];
        mutedUserIds.value = next;
        showToast(`${displayName || 'Usuário'} silenciado na sua timeline.`, 'info');
      };

      const unmuteAllActivityUsers = () => {
        mutedUserIds.value = window.FeedService ? window.FeedService.setMutedUserIds([]) : [];
        showToast('Todos os perfis silenciados foram restaurados.', 'success');
      };

      const openAuthorPublicProfile = (userIdOrHandle) => {
        if (!userIdOrHandle) return;
        openUserProfileInApp(userIdOrHandle, { page: 'profile' });
      };

      const formatRelativeTime = (isoDate) => {
        if (!isoDate) return '';
        const d = new Date(isoDate);
        if (isNaN(d.getTime())) return '';
        const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
        if (diffSec < 45) return 'agora';
        if (diffSec < 3600) return `há ${Math.floor(diffSec / 60)} min`;
        if (diffSec < 86400) return `há ${Math.floor(diffSec / 3600)} h`;
        if (diffSec < 86400 * 7) return `há ${Math.floor(diffSec / 86400)} d`;
        return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
      };

      const getActivityEventLabel = (type) => {
        if (type === 'release') return 'Atualização Oficial';
        if (type === 'finished') return 'zerou um jogo';
        if (type === 'playing') return 'começou a jogar';
        if (type === 'backlog') return 'adicionou ao backlog';
        return 'publicou na Atividade';
      };

      // =======================================================================
      // EDIÇÃO MASSIVA NA BIBLIOTECA DE JOGOS ZERADOS
      // =======================================================================
      const startBatchEditMode = () => {
        isBatchEditMode.value = true;
        activePage.value = 'library';
        heroTab.value = 'finished';
        selectedBatchGameIds.value = [];
        closeToolsMenu();
        showToast('Modo de edição massiva ativado. Selecione os jogos desejados na lista.', 'info');
        nextTick(() => {
          refreshLucideIcons();
        });
      };

      const exitBatchEditMode = () => {
        isBatchEditMode.value = false;
        selectedBatchGameIds.value = [];
        isBatchConfirmOpen.value = false;
        nextTick(() => {
          refreshLucideIcons();
        });
      };

      const toggleBatchSelect = (gameId) => {
        if (!gameId) return;
        const idx = selectedBatchGameIds.value.indexOf(gameId);
        if (idx >= 0) {
          selectedBatchGameIds.value.splice(idx, 1);
        } else {
          selectedBatchGameIds.value.push(gameId);
        }
      };

      const isBatchSelected = (gameId) => {
        if (!gameId) return false;
        return selectedBatchGameIds.value.includes(gameId);
      };

      const getCurrentlyVisibleFinishedGames = () => {
        if (currentGrouping.value === 'year') {
          if (yearViewMode.value === 'grouped') {
            return filteredFinishedGames.value || [];
          } else {
            return selectedYearGames.value || [];
          }
        }
        return filteredFinishedGames.value || [];
      };

      const isAllBatchSelected = computed(() => {
        const visible = getCurrentlyVisibleFinishedGames();
        if (!visible || visible.length === 0) return false;
        return visible.every(g => selectedBatchGameIds.value.includes(g.id));
      });

      const toggleSelectAllBatch = () => {
        const visible = getCurrentlyVisibleFinishedGames();
        if (!visible || visible.length === 0) return;
        if (isAllBatchSelected.value) {
          const visibleIds = new Set(visible.map(g => g.id));
          selectedBatchGameIds.value = selectedBatchGameIds.value.filter(id => !visibleIds.has(id));
        } else {
          const newIds = visible.map(g => g.id);
          selectedBatchGameIds.value = Array.from(new Set([...selectedBatchGameIds.value, ...newIds]));
        }
      };

      const selectBatchAllVisible = () => {
        const visible = getCurrentlyVisibleFinishedGames();
        if (!visible || visible.length === 0) return;
        const newIds = visible.map(g => g.id);
        selectedBatchGameIds.value = Array.from(new Set([...selectedBatchGameIds.value, ...newIds]));
      };

      const selectBatchEligible = () => {
        const visible = getCurrentlyVisibleFinishedGames();
        if (!visible || visible.length === 0) return;
        const eligible = visible.filter(g => !isGameReleaseDateOnly(g) && g.completionDate).map(g => g.id);
        selectedBatchGameIds.value = Array.from(new Set([...selectedBatchGameIds.value, ...eligible]));
      };

      const clearBatchSelection = () => {
        selectedBatchGameIds.value = [];
      };

      const selectedBatchGamesList = computed(() => {
        if (selectedBatchGameIds.value.length === 0) return [];
        const set = new Set(selectedBatchGameIds.value);
        return games.value.filter(g => set.has(g.id));
      });

      const openBatchConfirmModal = () => {
        if (selectedBatchGameIds.value.length === 0) {
          showToast('Selecione pelo menos um jogo para editar.', 'warning');
          return;
        }
        isBatchConfirmOpen.value = true;
        nextTick(() => {
          refreshLucideIcons();
        });
      };

      const executeBatchOperation = async () => {
        if (selectedBatchGameIds.value.length === 0) return;
        if (isBatchExecuting.value) return;

        isBatchExecuting.value = true;
        batchProgress.value = {
          current: 0,
          total: selectedBatchGameIds.value.length,
          message: 'Iniciando operação massiva...'
        };

        try {
          let updatedCount = 0;
          const targetIds = [...selectedBatchGameIds.value];

          for (let i = 0; i < targetIds.length; i++) {
            const gId = targetIds[i];
            const game = games.value.find(g => g.id === gId);
            if (!game || game.status !== 'Zerado') {
              batchProgress.value.current = i + 1;
              continue;
            }

            batchProgress.value.message = `Processando: ${game.title}...`;
            batchProgress.value.current = i + 1;

            if (batchOperation.value === 'replace_with_release_date') {
              let targetYear = null;

              // 1. Já possui releaseYear válido?
              if (game.releaseYear && typeof game.releaseYear === 'number' && game.releaseYear >= 1950 && game.releaseYear <= 2100) {
                targetYear = game.releaseYear;
              }

              // 2. Se não possui releaseYear, consulta IGDB
              if (!targetYear && window.IgdbService) {
                try {
                  let igdbResult = null;
                  const batchCreds = getScraperCredentials();
                  if (game.igdbId) {
                    igdbResult = await window.IgdbService.getGameById(game.igdbId, game.platform, batchCreds);
                  }
                  if (!igdbResult || !igdbResult.releaseYear) {
                    const searchResults = await window.IgdbService.searchGames(game.title, game.platform, batchCreds);
                    if (searchResults && searchResults.length > 0) {
                      igdbResult = searchResults[0];
                    }
                  }
                  if (igdbResult && igdbResult.releaseYear) {
                    targetYear = igdbResult.releaseYear;
                    game.releaseYear = targetYear;
                    if (igdbResult.id && !game.igdbId) {
                      game.igdbId = String(igdbResult.id);
                    }
                  }
                } catch (fetchErr) {
                  console.warn(`[BatchEdit] Não foi possível consultar IGDB para ${game.title}:`, fetchErr);
                }
              }

              // 3. Fallback se não encontrou no IGDB
              if (!targetYear) {
                if (game.completionYear) {
                  targetYear = Number(game.completionYear);
                } else if (game.completionDate && StorageService) {
                  targetYear = StorageService.extractCompletionYear(game.completionDate);
                } else {
                  targetYear = new Date().getFullYear();
                }
              }

              game.completionDate = null;
              game.completionYear = targetYear;
              game.isReleaseDateOnly = true;
              if (!game.releaseYear) {
                game.releaseYear = targetYear;
              }
              game.updatedAt = new Date().toISOString();
              updatedCount++;
            }
          }

          if (StorageService) {
            StorageService.saveGames(games.value);
            refreshStorageInfo();
          }

          if (typeof syncCloudToRemoteIfNeeded === 'function') {
            try {
              await syncCloudToRemoteIfNeeded();
            } catch (cloudErr) {
              console.warn('[BatchEdit] Falha ao sincronizar nuvem:', cloudErr);
            }
          }

          selectedBatchGameIds.value = [];
          isBatchConfirmOpen.value = false;
          showToast(`${updatedCount} jogo(s) atualizados com data de lançamento!`, 'success');
        } catch (err) {
          console.error('[BatchEdit] Erro na execução em lote:', err);
          showToast('Erro na edição massiva: ' + (err.message || ''), 'error');
        } finally {
          isBatchExecuting.value = false;
          nextTick(() => {
            refreshLucideIcons();
          });
        }
      };

      // =======================================================================
      // ORDENAÇÃO INTERATIVA E REORDENAÇÃO MANUAL NA TABELA
      // =======================================================================
      const toggleTableSort = (column) => {
        if (column === 'title') {
          sortBy.value = sortBy.value === 'title-asc' ? 'title-desc' : 'title-asc';
        } else if (column === 'platform') {
          sortBy.value = sortBy.value === 'platform-asc' ? 'platform-desc' : 'platform-asc';
        } else if (column === 'genre') {
          sortBy.value = sortBy.value === 'genre-asc' ? 'genre-desc' : 'genre-asc';
        } else if (column === 'date') {
          sortBy.value = sortBy.value === 'date-desc' ? 'date-asc' : 'date-desc';
        } else if (column === 'year') {
          sortBy.value = sortBy.value === 'year-desc' ? 'year-asc' : 'year-desc';
        } else if (column === 'time') {
          sortBy.value = sortBy.value === 'time-desc' ? 'time-asc' : 'time-desc';
        } else if (column === 'rating') {
          sortBy.value = sortBy.value === 'rating-desc' ? 'rating-asc' : 'rating-desc';
        } else if (column === 'condition') {
          sortBy.value = sortBy.value === 'condition-asc' ? 'condition-desc' : 'condition-asc';
        }
        refreshLucideIcons();
      };

      // =======================================================================
      // PERSISTÊNCIA DEBOUNCED & DRAG & DROP ULTRA-FLUIDO (JOGANDO AGORA & BIBLIOTECA)
      // =======================================================================
      const draggedGameId = ref(null);
      const draggingVisualId = ref(null);
      const dragSourceContext = ref('any');
      const dragSourceShelfId = ref(null);
      const dragOverGameId = ref(null);
      const dragOverPosition = ref(null); // 'before' | 'after' | null
      const dragOverShelfId = ref(null);
      const dragOverHeroTab = ref(null);
      const justDroppedGameId = ref(null);
      const dragLiveAnnouncement = ref('');

      let lastDragEndAt = 0;
      let justDroppedTimer = null;
      let dragVisualRaf = null;

      // Aliases para compatibilidade total com templates existentes
      const draggedNowPlayingGameId = draggedGameId;
      const draggedNowPlayingIndex = ref(null);
      const dragOverNowPlayingIndex = ref(null);

      let saveDebounceTimer = null;
      const debouncedSaveGames = (toastMsg = null) => {
        if (saveDebounceTimer) clearTimeout(saveDebounceTimer);
        saveDebounceTimer = setTimeout(() => {
          if (StorageService) {
            StorageService.saveGames(games.value);
          }
          refreshStorageInfo();
          if (toastMsg) showToast(toastMsg, 'info');
        }, 120);
      };

      const setNowPlayingLayout = (layout) => {
        nowPlayingLayout.value = layout;
        try {
          localStorage.setItem('nota11_nowplaying_layout', layout);
        } catch (e) {}
        nextTick(() => refreshLucideIcons());
      };

      const setBacklogLayout = (layout) => {
        backlogLayout.value = layout;
        try {
          localStorage.setItem('nota11_backlog_layout', layout);
        } catch (e) {}
        nextTick(() => refreshLucideIcons());
      };

      const setNowPlayingViewMode = (mode) => {
        nowPlayingViewMode.value = mode;
        try {
          localStorage.setItem('nota11_nowplaying_view', mode);
        } catch (e) {}
        nextTick(() => refreshLucideIcons());
      };

      const onCardZoomChange = (val) => {
        const num = parseInt(val, 10);
        if (!isNaN(num)) {
          cardZoom.value = Math.min(Math.max(num, 90), 300);
          try {
            localStorage.setItem('nota11_card_zoom', String(cardZoom.value));
          } catch (e) {}
        }
      };

      const resetCardZoom = () => {
        cardZoom.value = 165;
        try {
          localStorage.setItem('nota11_card_zoom', '165');
        } catch (e) {}
      };

      // =======================================================================
      // CONTROLES DE LAYOUT & ALTERNADOR HERO (JOGANDO AGORA VS BACKLOG)
      // =======================================================================
      const setHeroTab = (tab) => {
        const safeTab = (isPublicViewMode.value && tab === 'collection')
          ? (nowPlayingGames.value.length > 0 ? 'nowPlaying' : 'finished')
          : tab;
        heroTab.value = safeTab;
        if (!isPublicViewMode.value) {
          try {
            localStorage.setItem('nota11_hero_tab', safeTab);
          } catch (e) {}
        }
        nextTick(() => refreshLucideIcons());
      };

      const setNowPlayingCardSize = (size) => {
        if (size === 'list') setNowPlayingLayout('table');
        else setNowPlayingLayout('grid');
      };

      const setBacklogCardSize = (size) => {
        if (size === 'list') setBacklogLayout('table');
        else setBacklogLayout('grid');
      };

      const nowPlayingLayoutLabel = computed(() => nowPlayingLayout.value === 'table' ? 'Tabela' : 'Grade');
      const nowPlayingLayoutIcon = computed(() => nowPlayingLayout.value === 'table' ? 'list' : 'layout-grid');
      const backlogLayoutLabel = computed(() => backlogLayout.value === 'table' ? 'Tabela' : 'Grade');
      const backlogLayoutIcon = computed(() => backlogLayout.value === 'table' ? 'list' : 'layout-grid');

      const toggleNowPlayingLayoutMenu = (event) => {
        if (event) event.stopPropagation();
        isNowPlayingLayoutMenuOpen.value = !isNowPlayingLayoutMenuOpen.value;
      };

      const toggleBacklogLayoutMenu = (event) => {
        if (event) event.stopPropagation();
        isBacklogLayoutMenuOpen.value = !isBacklogLayoutMenuOpen.value;
      };


      const createPlayingCategory = (name = '', icon = 'folder') => {
        if (isPublicViewMode.value) return;
        const cleanName = (name || newCategoryName.value || '').trim();
        if (!cleanName) {
          showToast('Informe um nome para a categoria.', 'warning');
          return;
        }

        const exists = playingCategories.value.some(c => c.name.toLowerCase() === cleanName.toLowerCase());
        if (exists) {
          showToast('Já existe uma categoria com este nome.', 'warning');
          return;
        }

        const newCat = {
          id: `cat_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
          name: cleanName,
          icon: icon || 'folder'
        };

        playingCategories.value.push(newCat);
        newCategoryName.value = '';
        if (StorageService) {
          StorageService.savePlayingCategories(playingCategories.value);
        }
        refreshStorageInfo();
        showToast(`Categoria "${cleanName}" criada com sucesso!`, 'success');
        refreshLucideIcons();
      };

      const startEditPlayingCategory = (cat) => {
        if (isPublicViewMode.value) return;
        editingCategoryId.value = cat.id;
        editingCategoryName.value = cat.name;
      };

      const saveEditPlayingCategory = () => {
        if (isPublicViewMode.value || !editingCategoryId.value) return;
        const cleanName = editingCategoryName.value.trim();
        if (!cleanName) {
          showToast('O nome da categoria não pode ficar vazio.', 'warning');
          return;
        }

        const cat = playingCategories.value.find(c => c.id === editingCategoryId.value);
        if (cat) {
          cat.name = cleanName;
          if (StorageService) {
            StorageService.savePlayingCategories(playingCategories.value);
          }
          refreshStorageInfo();
          showToast('Categoria atualizada!', 'info');
        }
        editingCategoryId.value = null;
        editingCategoryName.value = '';
        refreshLucideIcons();
      };

      const cancelEditPlayingCategory = () => {
        editingCategoryId.value = null;
        editingCategoryName.value = '';
      };

      const deletePlayingCategory = (catId) => {
        if (isPublicViewMode.value) return;
        const cat = playingCategories.value.find(c => c.id === catId);
        const catName = cat ? cat.name : 'Categoria';

        playingCategories.value = playingCategories.value.filter(c => c.id !== catId);

        let affected = 0;
        games.value = games.value.map(g => {
          if (g.playingCategory === catId || (cat && g.playingCategory === cat.name)) {
            affected++;
            return { ...g, playingCategory: null };
          }
          return g;
        });

        if (StorageService) {
          StorageService.savePlayingCategories(playingCategories.value);
          StorageService.saveGames(games.value);
        }
        refreshStorageInfo();
        showToast(`Categoria "${catName}" excluída.${affected > 0 ? ` ${affected} jogo(s) movido(s) para Sem Categoria.` : ''}`, 'info');
        refreshLucideIcons();
      };

      const movePlayingCategory = (catId, direction) => {
        if (isPublicViewMode.value) return;
        const idx = playingCategories.value.findIndex(c => c.id === catId);
        if (idx === -1) return;
        const targetIdx = idx + direction;
        if (targetIdx < 0 || targetIdx >= playingCategories.value.length) return;

        const temp = playingCategories.value[idx];
        playingCategories.value[idx] = playingCategories.value[targetIdx];
        playingCategories.value[targetIdx] = temp;

        if (StorageService) {
          StorageService.savePlayingCategories(playingCategories.value);
        }
        refreshLucideIcons();
      };

      const getPlayingCategoryName = (catIdOrName) => {
        if (!catIdOrName) return null;
        const cat = playingCategories.value.find(c => c.id === catIdOrName || c.name.toLowerCase() === catIdOrName.toLowerCase());
        return cat ? cat.name : catIdOrName;
      };

      const setGamePlayingCategory = (gameId, catId) => {
        const game = games.value.find(g => g.id === gameId);
        if (game) {
          game.playingCategory = catId === 'uncategorized' ? null : catId;
          debouncedSaveGames(`Jogo movido para "${getPlayingCategoryName(catId) || 'Sem Categoria'}"`);
        }
      };

      // Auxiliar: Retorna a lista visível atual para o contexto do arraste
      const getVisibleListForDrag = (context, shelfId = null) => {
        if (context === 'nowPlaying') {
          if (shelfId !== null) {
            const shelf = playingShelves.value.find(s => s.id === shelfId);
            return shelf ? shelf.games : [];
          }
          return nowPlayingGames.value;
        }
        if (context === 'backlog') {
          return backlogGames.value;
        }
        if (context === 'year' || context === 'year-table') {
          return selectedYearGames.value;
        }
        if (context === 'library' || context === 'table' || context === 'yearGroup') {
          return filteredFinishedGames.value;
        }
        return games.value;
      };

      // Auxiliar: Calcula se o drop será 'before', 'after' ou null (no-op / mesma posição)
      const resolveDropPosition = (event, targetGame, shelfId = null, isRow = false) => {
        const sourceId = draggedGameId.value;
        if (!sourceId || !targetGame || !targetGame.id || targetGame.id === sourceId) {
          return null;
        }

        let ratio = 0.5;
        const el = event && event.currentTarget && typeof event.currentTarget.getBoundingClientRect === 'function'
          ? event.currentTarget
          : null;

        if (el) {
          const rect = el.getBoundingClientRect();
          if (isRow && rect.height > 0) {
            ratio = (event.clientY - rect.top) / rect.height;
          } else if (!isRow && rect.width > 0) {
            ratio = (event.clientX - rect.left) / rect.width;
          }
          ratio = Math.max(0, Math.min(1, ratio));
        }

        const visList = getVisibleListForDrag(dragSourceContext.value, shelfId);
        const sourceVisIdx = visList.findIndex(g => g.id === sourceId);
        const targetVisIdx = visList.findIndex(g => g.id === targetGame.id);

        // Mesmo container/lista visível: evita zonas no-op entre o card arrastado e seus vizinhos imediatos
        if (sourceVisIdx !== -1 && targetVisIdx !== -1) {
          if (targetVisIdx === sourceVisIdx + 1) {
            // Card imediatamente seguinte: borda esquerda imediata é a própria posição atual (no-op)
            return ratio < 0.22 ? null : 'after';
          }
          if (targetVisIdx === sourceVisIdx - 1) {
            // Card imediatamente anterior: borda direita imediata é a própria posição atual (no-op)
            return ratio > 0.78 ? null : 'before';
          }
        }

        return ratio < 0.5 ? 'before' : 'after';
      };

      // Auxiliar: Captura posições (FLIP) dos cards/linhas visíveis na viewport antes da reordenação
      const captureCardRects = () => {
        const rects = new Map();
        if (typeof document === 'undefined' || typeof window === 'undefined') return rects;
        if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
          return rects;
        }
        const vh = window.innerHeight || 900;
        const nodes = document.querySelectorAll('[data-game-id]');
        nodes.forEach((node) => {
          const id = node.getAttribute('data-game-id');
          if (!id) return;
          const r = node.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) return;
          if (r.bottom < -300 || r.top > vh + 300) return;
          rects.set(id, { left: r.left, top: r.top });
        });
        return rects;
      };

      // Auxiliar: Anima suavemente (FLIP) os cards/linhas que mudaram de posição
      const animateCardFlip = (prevRects) => {
        if (!prevRects || prevRects.size === 0 || typeof document === 'undefined') return;
        if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
          return;
        }
        const nodes = document.querySelectorAll('[data-game-id]');
        nodes.forEach((node) => {
          const id = node.getAttribute('data-game-id');
          if (!id || !prevRects.has(id)) return;
          const oldRect = prevRects.get(id);
          const newRect = node.getBoundingClientRect();
          const dx = oldRect.left - newRect.left;
          const dy = oldRect.top - newRect.top;
          if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
          if (typeof node.animate === 'function') {
            node.getAnimations().forEach((anim) => {
              if (anim.id === 'nota11-flip') anim.cancel();
            });
            const anim = node.animate(
              [
                { transform: `translate3d(${dx}px, ${dy}px, 0)` },
                { transform: 'translate3d(0, 0, 0)' }
              ],
              {
                duration: 260,
                easing: 'cubic-bezier(0.22, 1, 0.36, 1)'
              }
            );
            anim.id = 'nota11-flip';
          }
        });
      };

      // Auxiliar: Materializa a ordenação visual atual em games.value antes de alternar para sortBy='custom'
      const syncVisibleFinishedOrder = (list) => {
        const visibleOrdered = filteredFinishedGames.value;
        if (!visibleOrdered || visibleOrdered.length === 0) return list;
        const visibleIds = new Set(visibleOrdered.map(g => g.id));
        const orderedQueue = [...visibleOrdered];
        return list.map(g => (visibleIds.has(g.id) ? orderedQueue.shift() : g));
      };

      // 1. Início do Arraste de Jogo
      const onGameDragStart = (event, game, context = 'any', shelfId = null) => {
        if (isPublicViewMode.value || !game || !game.id) {
          if (event && event.preventDefault) event.preventDefault();
          return;
        }
        draggedGameId.value = game.id;
        dragSourceContext.value = context || 'any';
        dragSourceShelfId.value = shelfId;
        dragOverGameId.value = null;
        dragOverPosition.value = null;

        if (event && event.dataTransfer) {
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', String(game.id));
        }

        // Aplica classe visual no próximo frame para que o navegador capture o ghost do card nítido
        if (dragVisualRaf && typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(dragVisualRaf);
        }
        const startedId = game.id;
        if (typeof requestAnimationFrame === 'function') {
          dragVisualRaf = requestAnimationFrame(() => {
            dragVisualRaf = null;
            if (draggedGameId.value === startedId) {
              draggingVisualId.value = startedId;
              if (typeof document !== 'undefined') {
                document.documentElement.classList.add('is-dragging-card');
              }
            }
          });
        } else {
          draggingVisualId.value = startedId;
        }
      };

      // 2. DragOver sobre Card / Linha Alvo
      const onGameDragOver = (event, targetGame, shelfId = null, isRow = false) => {
        if (!draggedGameId.value) return;
        if (event && event.preventDefault) {
          event.preventDefault();
        }

        if (!targetGame || targetGame.id === draggedGameId.value) {
          dragOverGameId.value = null;
          dragOverPosition.value = null;
          if (event && event.dataTransfer) {
            event.dataTransfer.dropEffect = 'none';
          }
          return;
        }

        const pos = resolveDropPosition(event, targetGame, shelfId, isRow);
        if (!pos) {
          if (dragOverGameId.value === targetGame.id) {
            dragOverGameId.value = null;
            dragOverPosition.value = null;
          }
          if (event && event.dataTransfer) {
            event.dataTransfer.dropEffect = 'none';
          }
          return;
        }

        if (event && event.dataTransfer) {
          event.dataTransfer.dropEffect = 'move';
        }
        if (dragOverGameId.value !== targetGame.id) {
          dragOverGameId.value = targetGame.id;
        }
        if (dragOverPosition.value !== pos) {
          dragOverPosition.value = pos;
        }
        if (shelfId !== null && dragOverShelfId.value !== shelfId) {
          dragOverShelfId.value = shelfId;
        }
      };

      // 2b. DragLeave ao sair de um Card / Linha
      const onGameDragLeave = (event, targetGame) => {
        if (event && event.currentTarget && event.relatedTarget && event.currentTarget.contains(event.relatedTarget)) {
          return;
        }
        if (targetGame && dragOverGameId.value === targetGame.id) {
          dragOverGameId.value = null;
          dragOverPosition.value = null;
        }
      };

      // 3. DragOver / DragLeave sobre Prateleira (Dropzone)
      const onShelfDragOver = (event, shelfId) => {
        if (!draggedGameId.value) return;
        if (event) {
          event.preventDefault();
          if (event.dataTransfer) {
            event.dataTransfer.dropEffect = 'move';
          }
        }
        if (dragOverShelfId.value !== shelfId) {
          dragOverShelfId.value = shelfId;
        }
      };

      const onShelfDragLeave = (event, shelfId) => {
        // Suporte a assinatura legada onShelfDragLeave(shelfId) e nova onShelfDragLeave($event, shelfId)
        let resolvedShelfId = shelfId;
        if (typeof event === 'string') {
          resolvedShelfId = event;
        } else if (event && event.currentTarget && event.relatedTarget && event.currentTarget.contains(event.relatedTarget)) {
          return;
        }
        if (dragOverShelfId.value === resolvedShelfId) {
          dragOverShelfId.value = null;
        }
      };

      // 4. Drop sobre Card / Linha Alvo (Reordenação Precisa + FLIP, sem jogar para #1 ao soltar no mesmo lugar)
      const onGameDrop = (event, targetGame, targetShelfId = null, isRow = false) => {
        if (event) {
          if (event.preventDefault) event.preventDefault();
          if (event.stopPropagation) event.stopPropagation();
        }
        if (isPublicViewMode.value) {
          onGameDragEnd();
          return;
        }

        const sourceId = draggedGameId.value;
        const targetId = targetGame ? targetGame.id : null;

        // Se soltou sobre si mesmo ou sem alvo válido, cancela sem alterar nenhuma posição!
        if (!sourceId || !targetId || sourceId === targetId) {
          onGameDragEnd();
          return;
        }

        const pos = (dragOverGameId.value === targetId && dragOverPosition.value)
          ? dragOverPosition.value
          : resolveDropPosition(event, targetGame, targetShelfId, isRow);

        const sourceGameRef = games.value.find(g => g.id === sourceId);
        if (!sourceGameRef) {
          onGameDragEnd();
          return;
        }

        const normalizedTargetShelf = targetShelfId !== null
          ? (targetShelfId === 'uncategorized' ? null : targetShelfId)
          : undefined;
        const shelfChanged = normalizedTargetShelf !== undefined && (sourceGameRef.playingCategory || null) !== normalizedTargetShelf;

        // Zona no-op na mesma prateleira: mantém exatamente na posição original
        if (!pos && !shelfChanged) {
          onGameDragEnd();
          return;
        }

        const isFinishedContext = ['library', 'year', 'yearGroup', 'table', 'year-table'].includes(dragSourceContext.value);
        const prevRects = captureCardRects();

        let list = [...games.value];
        if (isFinishedContext && sortBy.value !== 'custom') {
          list = syncVisibleFinishedOrder(list);
        }

        const sourceIdx = list.findIndex(g => g.id === sourceId);
        if (sourceIdx === -1) {
          onGameDragEnd();
          return;
        }

        const [movedGame] = list.splice(sourceIdx, 1);

        if (normalizedTargetShelf !== undefined) {
          movedGame.playingCategory = normalizedTargetShelf;
        }

        const targetIdx = list.findIndex(g => g.id === targetId);
        if (targetIdx === -1) {
          // Fallback seguro: devolve para a posição original (nunca unshift!)
          list.splice(sourceIdx, 0, movedGame);
          onGameDragEnd();
          return;
        }

        const insertIdx = pos === 'after' ? targetIdx + 1 : targetIdx;

        // Se o índice final é idêntico ao original e não houve troca de prateleira, nada mudou
        if (insertIdx === sourceIdx && !shelfChanged && !(isFinishedContext && sortBy.value !== 'custom')) {
          onGameDragEnd();
          return;
        }

        list.splice(insertIdx, 0, movedGame);

        if (isFinishedContext || (movedGame.status === 'Zerado' && dragSourceContext.value !== 'nowPlaying')) {
          sortBy.value = 'custom';
        }

        games.value = list;

        // Realce sutil de assentamento no card movido
        if (justDroppedTimer) clearTimeout(justDroppedTimer);
        justDroppedGameId.value = sourceId;
        justDroppedTimer = setTimeout(() => {
          justDroppedGameId.value = null;
        }, 480);

        // Anúncio acessível (screen readers) da nova posição
        dragLiveAnnouncement.value = '';
        setTimeout(() => {
          dragLiveAnnouncement.value = `"${movedGame.title}" reposicionado na lista.`;
        }, 30);

        debouncedSaveGames();
        onGameDragEnd();

        nextTick(() => {
          animateCardFlip(prevRects);
        });
      };

      // 5. Drop Direto na Prateleira (espaço vazio da prateleira)
      const onShelfDrop = (event, shelfId) => {
        let resolvedShelfId = shelfId;
        if (typeof event === 'string') {
          resolvedShelfId = event;
        } else if (event && event.preventDefault) {
          event.preventDefault();
        }
        if (isPublicViewMode.value) {
          onGameDragEnd();
          return;
        }
        const sourceId = draggedGameId.value;
        if (!sourceId) {
          onGameDragEnd();
          return;
        }

        const game = games.value.find(g => g.id === sourceId);
        if (game) {
          const newCat = resolvedShelfId === 'uncategorized' ? null : resolvedShelfId;
          if ((game.playingCategory || null) !== newCat) {
            const prevRects = captureCardRects();
            game.playingCategory = newCat;
            const catName = getPlayingCategoryName(resolvedShelfId) || 'Sem Categoria';
            debouncedSaveGames(`Jogo movido para "${catName}"!`);
            nextTick(() => animateCardFlip(prevRects));
          }
        }
        onGameDragEnd();
      };

      // 6. Fim do Arraste (drop, cancelamento ou Escape)
      const onGameDragEnd = () => {
        if (dragVisualRaf && typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(dragVisualRaf);
          dragVisualRaf = null;
        }
        if (draggedGameId.value) {
          lastDragEndAt = Date.now();
        }
        draggedGameId.value = null;
        draggingVisualId.value = null;
        dragSourceContext.value = 'any';
        dragSourceShelfId.value = null;
        dragOverGameId.value = null;
        dragOverPosition.value = null;
        dragOverShelfId.value = null;
        dragOverHeroTab.value = null;
        draggedNowPlayingIndex.value = null;
        dragOverNowPlayingIndex.value = null;
        if (typeof document !== 'undefined') {
          document.documentElement.classList.remove('is-dragging-card');
        }
      };

      // 7. Soltar sobre Abas Principais (Jogando Agora / Backlog)
      const onDropOnHeroTab = (targetTab) => {
        if (isPublicViewMode.value) {
          onGameDragEnd();
          return;
        }
        const sourceId = draggedGameId.value;
        dragOverHeroTab.value = null;
        if (!sourceId) {
          onGameDragEnd();
          return;
        }

        const game = games.value.find(g => g.id === sourceId);
        if (!game) {
          onGameDragEnd();
          return;
        }

        if (targetTab === 'backlog') {
          if (game.status !== 'Backlog') {
            moveToBacklog(game);
          }
        } else if (targetTab === 'nowPlaying') {
          if (game.status === 'Backlog') {
            startPlayingBacklogGame(game);
          } else if (game.status === 'Zerado') {
            game.isNowPlaying = true;
            debouncedSaveGames(`"${game.title}" adicionado a Jogando Agora!`);
            setHeroTab('nowPlaying');
          }
        }
        onGameDragEnd();
      };

      // Métodos de compatibilidade
      const onNowPlayingDragStart = (event, game) => onGameDragStart(event, game, 'nowPlaying');
      const onNowPlayingDragOver = (event, targetGame, shelfId = null) => onGameDragOver(event, targetGame, shelfId);
      const onNowPlayingDragEnter = (event, targetGame) => onGameDragOver(event, targetGame);
      const onNowPlayingDragLeave = () => {};
      const onNowPlayingDrop = (event, targetGame, targetShelfId = null) => onGameDrop(event, targetGame, targetShelfId);
      const onNowPlayingDragEnd = () => onGameDragEnd();

      const moveNowPlayingGame = (gameId, direction) => {
        if (isPublicViewMode.value) return;
        const nowPlayingList = [...nowPlayingGames.value];
        const idx = nowPlayingList.findIndex(g => g.id === gameId);
        if (idx === -1) return;
        const targetIdx = idx + direction;
        if (targetIdx < 0 || targetIdx >= nowPlayingList.length) return;

        const temp = nowPlayingList[idx];
        nowPlayingList[idx] = nowPlayingList[targetIdx];
        nowPlayingList[targetIdx] = temp;

        const otherGames = games.value.filter(g => !nowPlayingGames.value.some(np => np.id === g.id));
        games.value = [...nowPlayingList, ...otherGames];

        debouncedSaveGames();
      };

      // 4. AÇÕES DO BACKLOG (TRANSIÇÃO RÁPIDA, REORDENAÇÃO & HLTB)
      // =======================================================================
      const startPlayingBacklogGame = (game) => {
        if (isPublicViewMode.value || !game) return;
        const idx = games.value.findIndex(g => g.id === game.id);
        if (idx === -1) return;

        games.value[idx].status = 'Jogando';
        games.value[idx].isNowPlaying = false;
        games.value[idx].updatedAt = new Date().toISOString();

        if (detailGame.value && detailGame.value.id === game.id) {
          detailGame.value.status = 'Jogando';
        }

        if (StorageService) {
          StorageService.saveGames(games.value);
          refreshStorageInfo();
        }

        publishAutoGameActivity('playing', games.value[idx]);
        showToast(`🎮 "${game.title}" movido para Jogando Agora! Bom jogo!`, 'success');
        setHeroTab('nowPlaying');
      };

      const moveToBacklog = (game) => {
        if (isPublicViewMode.value || !game) return;
        const idx = games.value.findIndex(g => g.id === game.id);
        if (idx === -1) return;

        games.value[idx].status = 'Backlog';
        games.value[idx].isNowPlaying = false;
        games.value[idx].updatedAt = new Date().toISOString();

        if (detailGame.value && detailGame.value.id === game.id) {
          detailGame.value.status = 'Backlog';
        }

        if (StorageService) {
          StorageService.saveGames(games.value);
          refreshStorageInfo();
        }

        publishAutoGameActivity('backlog', games.value[idx]);
        showToast(`📋 "${game.title}" movido para o Backlog!`, 'info');
        nextTick(() => refreshLucideIcons());
      };

      const moveBacklogGame = (gameId, direction) => {
        if (isPublicViewMode.value) return;
        const backlogList = [...backlogGames.value];
        const idx = backlogList.findIndex(g => g.id === gameId);
        if (idx === -1) return;
        const targetIdx = idx + direction;
        if (targetIdx < 0 || targetIdx >= backlogList.length) return;

        const temp = backlogList[idx];
        backlogList[idx] = backlogList[targetIdx];
        backlogList[targetIdx] = temp;

        const otherGames = games.value.filter(g => !backlogGames.value.some(bg => bg.id === g.id));
        games.value = [...backlogList, ...otherGames];

        debouncedSaveGames();
        nextTick(() => refreshLucideIcons());
      };

      const fetchHltbForBacklogGame = async (game) => {
        if (isPublicViewMode.value || !game || !game.title) return;
        if (!window.HltbService) {
          showToast('Serviço HLTB não carregado.', 'error');
          return;
        }

        try {
          const isPlat = Boolean(game.isPlatinum) || game.completionCondition === 'Platinado/Perfeitos';
          const condition = isPlat ? 'Platinado/Perfeitos' : (game.completionCondition || 'Condição Padrão');
          const res = await window.HltbService.getEstimatedPlaytime(game.title, condition);
          if (res.found && res.seconds > 0) {
            const idx = games.value.findIndex(g => g.id === game.id);
            if (idx !== -1) {
              games.value[idx].playtime = res.playtime;
              games.value[idx].playtimeHours = res.hours;
              games.value[idx].updatedAt = new Date().toISOString();
              if (StorageService) {
                StorageService.saveGames(games.value);
                refreshStorageInfo();
              }
            }
            if (detailGame.value && detailGame.value.id === game.id) {
              detailGame.value.playtime = res.playtime;
              detailGame.value.playtimeHours = res.hours;
            }
            showToast(`HLTB: ${res.hours}h estimadas para "${res.gameName || game.title}" (${res.timeType})`, 'success');
          } else {
            showToast(`HLTB: ${res.reason || 'Nenhum tempo encontrado no HLTB.'}`, 'warning');
          }
        } catch (err) {
          showToast('Erro ao consultar HLTB: ' + (err.message || ''), 'error');
        }
        nextTick(() => refreshLucideIcons());
      };

      const runBacklogHltbSync = async (targets) => {
        if (isPublicViewMode.value) return;
        if (!window.HltbService) {
          showToast('Serviço HLTB não carregado.', 'error');
          return;
        }

        isBacklogHltbSyncing.value = true;
        let updatedCount = 0;
        let failedCount = 0;

        showToast(`Consultando HLTB para ${targets.length} jogos do Backlog...`, 'info');

        for (let i = 0; i < targets.length; i++) {
          const game = targets[i];
          try {
            const isPlat = Boolean(game.isPlatinum) || game.completionCondition === 'Platinado/Perfeitos';
            const condition = isPlat ? 'Platinado/Perfeitos' : (game.completionCondition || 'Condição Padrão');
            const res = await window.HltbService.getEstimatedPlaytime(game.title, condition);
            if (res.found && res.seconds > 0) {
              const liveGame = games.value.find(g => g.id === game.id);
              if (liveGame) {
                liveGame.playtime = res.playtime;
                liveGame.playtimeHours = res.hours;
                liveGame.updatedAt = new Date().toISOString();
                updatedCount++;
              }
            }
          } catch (e) {
            failedCount++;
          }
          if (i < targets.length - 1) {
            await new Promise(r => setTimeout(r, 220));
          }
        }

        isBacklogHltbSyncing.value = false;
        if (StorageService) {
          StorageService.saveGames(games.value);
          refreshStorageInfo();
        }

        if (updatedCount > 0) {
          showToast(`Estimativas HLTB concluídas! ${updatedCount} de ${targets.length} jogos atualizados no Backlog.`, 'success');
        } else {
          showToast('Nenhuma nova estimativa encontrada no HLTB.', 'info');
        }
        nextTick(() => refreshLucideIcons());
      };

      const syncAllBacklogHltb = async () => {
        const targets = [...backlogEligibleGames.value];
        if (targets.length === 0) {
          const allBacklog = [...backlogGames.value];
          if (allBacklog.length === 0) {
            showToast('Nenhum jogo no Backlog para estimar.', 'info');
            return;
          }
          await runBacklogHltbSync(allBacklog);
          return;
        }
        await runBacklogHltbSync(targets);
      };

      const moveGameInList = (gameId, direction) => {
        if (isPublicViewMode.value) return;
        const idx = games.value.findIndex(g => g.id === gameId);
        if (idx === -1) return;
        const targetIdx = idx + direction;
        if (targetIdx < 0 || targetIdx >= games.value.length) return;

        const list = [...games.value];
        const temp = list[idx];
        list[idx] = list[targetIdx];
        list[targetIdx] = temp;

        sortBy.value = 'custom';
        games.value = list;

        debouncedSaveGames();
      };

      const getPriorityMeta = (priorityVal) => {
        const p = (priorityVal || '').toLowerCase().trim();
        if (p === 'alta' || p === 'high' || p === '1' || p === 'p1') {
          return {
            value: 'alta',
            label: 'Alta Prioridade (Foco Principal)',
            shortLabel: 'Alta Prioridade',
            badgeClass: 'badge-priority-alta',
            icon: 'flame'
          };
        }
        if (p === 'media' || p === 'média' || p === 'medium' || p === '2' || p === 'p2') {
          return {
            value: 'media',
            label: 'Média Prioridade (Em Andamento)',
            shortLabel: 'Média Prioridade',
            badgeClass: 'badge-priority-media',
            icon: 'activity'
          };
        }
        if (p === 'baixa' || p === 'low' || p === '3' || p === 'p3') {
          return {
            value: 'baixa',
            label: 'Baixa Prioridade (Casual)',
            shortLabel: 'Baixa Prioridade',
            badgeClass: 'badge-priority-baixa',
            icon: 'coffee'
          };
        }
        return null;
      };

      const setGamePriority = (game, priorityVal) => {
        if (isPublicViewMode.value) return;
        const idx = games.value.findIndex(g => g.id === game.id);
        if (idx !== -1) {
          games.value[idx].priority = priorityVal || null;
          games.value[idx].updatedAt = new Date().toISOString();
          if (StorageService) {
            StorageService.saveGames(games.value);
          }
          refreshStorageInfo();
          const meta = getPriorityMeta(priorityVal);
          if (meta) {
            showToast(`Prioridade de "${game.title}" definida para ${meta.shortLabel}!`, 'success');
          } else {
            showToast(`Prioridade de "${game.title}" removida.`, 'info');
          }
          refreshLucideIcons();
        }
      };

      const cycleGamePriority = (game) => {
        if (isPublicViewMode.value) return;
        const current = (game.priority || '').toLowerCase();
        let next = '';
        if (!current) next = 'alta';
        else if (current === 'alta') next = 'media';
        else if (current === 'media') next = 'baixa';
        else if (current === 'baixa') next = '';
        setGamePriority(game, next);
      };

      watch([currentGrouping, currentLayout], ([newGrouping, newLayout]) => {
        if (settings.value) {
          settings.value.grouping = newGrouping;
          settings.value.layout = newLayout;
          settings.value.defaultView = newGrouping === 'year' ? 'year' : newLayout;
          settings.value.yearViewMode = newLayout;
          if (StorageService) StorageService.saveSettings(settings.value);
        }
        refreshLucideIcons();
      });

      const getAdaptiveKpiClass = (val) => {
        if (val === null || val === undefined) return 'text-xl font-black leading-tight';
        const str = String(val).trim();
        const len = str.length;
        if (len >= 12) return 'text-[11px] font-black tracking-tighter leading-tight';
        if (len >= 9) return 'text-xs font-black tracking-tighter leading-tight';
        if (len >= 7) return 'text-sm font-black tracking-tight leading-tight';
        if (len >= 6) return 'text-base font-black tracking-tight leading-tight';
        return 'text-xl font-black leading-tight';
      };

      // =======================================================================
      // NUVEM & SUPABASE (AUTENTICAÇÃO, SINCRONIZAÇÃO E RECUPERAÇÃO)
      // =======================================================================
      const openCloudModal = (preferredTab = null) => {
        if (isLoggedInViewingOther.value) {
          exitViewedProfile({ targetPage: 'library', updateUrl: true });
        }
        cloudErrorMessage.value = '';
        cloudSuccessMessage.value = '';
        const safeTab = preferredTab && preferredTab !== 'config' ? preferredTab : null;
        if (safeTab) {
          cloudModalTab.value = safeTab;
        } else if (cloudUser.value) {
          cloudModalTab.value = 'account';
        } else {
          cloudModalTab.value = 'login';
        }
        isCloudModalOpen.value = true;
        nextTick(() => refreshLucideIcons());
      };

      const closeCloudModal = () => {
        isCloudModalOpen.value = false;
      };

      const continueWithoutLogin = () => {
        isCloudModalOpen.value = false;
        hasEnteredLocalGuestMode.value = true;
        showToast('Continuando sem login. Seus jogos permanecem salvos no navegador!', 'info');
      };

      const isGuestHeaderMode = computed(() => {
        if (isVisitorPublicView.value) return true;
        return !cloudUser.value
          && !isPublicViewMode.value
          && !hasEnteredLocalGuestMode.value
          && (!games.value || games.value.length === 0)
          && (!collectionGames.value || collectionGames.value.length === 0);
      });

      const isLandingScreen = computed(() => {
        return isGuestHeaderMode.value && !isVisitorPublicView.value && activePage.value === 'library';
      });

      const setLandingAuthTab = (tab) => {
        landingAuthTab.value = tab;
        cloudErrorMessage.value = '';
        cloudSuccessMessage.value = '';
      };

      const focusLandingAuth = (tab = 'login') => {
        if (isVisitorPublicView.value) {
          cloudModalTab.value = tab === 'register' ? 'register' : 'login';
          cloudErrorMessage.value = '';
          cloudSuccessMessage.value = '';
          isCloudModalOpen.value = true;
          nextTick(() => refreshLucideIcons());
          return;
        }
        setLandingAuthTab(tab);
        if (activePage.value !== 'library') {
          activePage.value = 'library';
        }
        nextTick(() => {
          const el = document.getElementById('landing-auth-card');
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            const emailInput = el.querySelector('input[type="email"]');
            if (emailInput) emailInput.focus();
          }
          refreshLucideIcons();
        });
      };

      const enterLocalGuestMode = () => {
        hasEnteredLocalGuestMode.value = true;
        activePage.value = 'library';
        showToast('Modo local ativado! Você pode entrar ou criar sua conta na nuvem a qualquer momento.', 'info');
        nextTick(() => refreshLucideIcons());
      };

      // -----------------------------------------------------------------------
      // SINCRONIZAÇÃO EM NUVEM (SUPABASE) - INTELIGENTE & BIDIRECIONAL
      // -----------------------------------------------------------------------

      const formatCloudCountsSummary = (gamesCount = 0, colCount = 0) => {
        const gLabel = `${gamesCount} ${gamesCount === 1 ? 'jogo' : 'jogos'}`;
        if (colCount > 0) {
          return `${gLabel} + ${colCount} na Coleção`;
        }
        return gLabel;
      };

      const syncToCloud = async (isManual = false) => {
        if (isPublicViewMode.value) {
          return { success: false, error: 'Visualizando perfil de outro jogador' };
        }
        if (!cloudUser.value || !window.SupabaseService) {
          if (isManual) showToast('Faça login para sincronizar com a nuvem.', 'warning');
          return { success: false, error: 'Não autenticado' };
        }

        const localGamesCount = (games.value || []).length;
        const localColCount = (collectionGames.value || []).length;
        const localTotal = localGamesCount + localColCount;

        // SEGURANÇA CRÍTICA: Previne que o auto-sync em segundo plano envie biblioteca+coleção vazias e apague o banco na nuvem
        if (!isManual && localTotal === 0) {
          console.warn('[Supabase] Auto-sync evitado: biblioteca e coleção locais vazias para proteger os dados na nuvem.');
          return { success: false, error: 'Lista vazia' };
        }

        if (isManual) {
          if (localTotal === 0) {
            const confirmEmpty = confirm('Sua biblioteca e coleção locais estão vazias (0 jogos). Tem certeza que deseja sobrescrever a nuvem com uma lista vazia?');
            if (!confirmEmpty) return { success: false, error: 'Cancelado' };
          } else {
            const confirmPush = confirm(`Enviar seus dados locais (${formatCloudCountsSummary(localGamesCount, localColCount)}) para a nuvem? A versão anterior salva na nuvem será substituída.`);
            if (!confirmPush) return { success: false, error: 'Cancelado' };
          }
        }

        isCloudSyncing.value = true;
        try {
          const payload = {
            games: games.value,
            collection: collectionGames.value,
            settings: settings.value,
            profile: userProfile.value,
            playingCategories: playingCategories.value
          };
          const res = await window.SupabaseService.saveUserData(payload);
          if (res && res.success === false) {
            throw new Error(res.error || 'Erro ao salvar dados na nuvem.');
          }
          const syncTime = res.timestamp || new Date().toISOString();
          lastCloudSync.value = syncTime;
          if (StorageService) {
            StorageService.clearPendingChanges(syncTime);
          }
          if (isManual) {
            showToast('Dados enviados para a nuvem com sucesso!', 'success');
          }
          return { success: true, timestamp: syncTime };
        } catch (err) {
          console.error('[CloudSync] Erro no upload para a nuvem:', err);
          if (isManual) {
            showToast(err.message || 'Erro ao sincronizar com a nuvem.', 'error');
          }
          return { success: false, error: err.message };
        } finally {
          isCloudSyncing.value = false;
          nextTick(() => refreshLucideIcons());
        }
      };

      const syncFromCloud = async (isManual = false, customCloudData = null) => {
        if (!cloudUser.value || !window.SupabaseService) {
          if (isManual) showToast('Faça login para baixar da nuvem.', 'warning');
          return { success: false, error: 'Não autenticado' };
        }

        isCloudSyncing.value = true;
        isApplyingCloudSync = true;
        try {
          const cloudData = customCloudData || await window.SupabaseService.loadUserData(cloudUser.value.id);
          if (cloudData) {
            const localGamesCount = (games.value || []).length;
            const localColCount = (collectionGames.value || []).length;
            const cloudGamesCount = Array.isArray(cloudData.games) ? cloudData.games.length : 0;
            const cloudColCount = Array.isArray(cloudData.collection) ? cloudData.collection.length : 0;

            if (isManual && (localGamesCount + localColCount) > 0 && !customCloudData) {
              const cloudDate = cloudData.updatedAt ? new Date(cloudData.updatedAt).toLocaleString('pt-BR') : 'data desconhecida';
              const confirmLoad = confirm(
                `Substituir seus dados locais (${formatCloudCountsSummary(localGamesCount, localColCount)}) pela versão da nuvem (${formatCloudCountsSummary(cloudGamesCount, cloudColCount)}, salva em ${cloudDate})?`
              );
              if (!confirmLoad) {
                return { success: false, error: 'Cancelado' };
              }
            }
            if (StorageService) {
              StorageService.applyCloudData(cloudData);
              loadActiveProfileData();
            } else {
              if (Array.isArray(cloudData.games)) games.value = cloudData.games;
              if (Array.isArray(cloudData.collection)) collectionGames.value = cloudData.collection;
              if (cloudData.profile) userProfile.value = cloudData.profile;
              if (cloudData.settings) settings.value = { ...settings.value, ...cloudData.settings };
              if (Array.isArray(cloudData.playingCategories)) playingCategories.value = cloudData.playingCategories;
            }
            refreshStorageInfo();
            const syncTime = cloudData.updatedAt || new Date().toISOString();
            lastCloudSync.value = syncTime;
            if (isManual) {
              showToast('Dados baixados da nuvem com sucesso!', 'success');
            }
            return { success: true, data: cloudData };
          } else {
            if (isManual) {
              showToast('Nenhum dado encontrado na nuvem para este usuário.', 'info');
            }
            return { success: false, error: 'Nenhum dado encontrado' };
          }
        } catch (err) {
          console.error('[CloudSync] Erro ao baixar da nuvem:', err);
          if (isManual) {
            showToast(err.message || 'Erro ao baixar dados da nuvem.', 'error');
          }
          return { success: false, error: err.message };
        } finally {
          setTimeout(() => {
            isApplyingCloudSync = false;
          }, 400);
          isCloudSyncing.value = false;
          nextTick(() => refreshLucideIcons());
        }
      };

      const checkAndSyncCloud = async ({ isManual = false, silent = false } = {}) => {
        if (isPublicViewMode.value) return;
        if (!cloudUser.value || !window.SupabaseService) {
          if (isManual) showToast('Faça login para sincronizar com a nuvem.', 'warning');
          return;
        }
        if (isCloudSyncing.value) return;

        isCloudSyncing.value = true;
        try {
          // 1. Carrega dados da nuvem
          const cloudData = await window.SupabaseService.loadUserData(cloudUser.value.id);

          // 2. Obtém timestamp e status de modificações locais
          const localUpdatedAtStr = StorageService ? StorageService.getLocalUpdatedAt() : localStorage.getItem('nota11_local_updated_at');
          const localHasPending = StorageService ? StorageService.hasPendingChanges() : false;
          const lastSyncStr = localStorage.getItem('nota11_supabase_last_sync');

          const localTime = localUpdatedAtStr ? new Date(localUpdatedAtStr).getTime() : 0;
          const cloudTime = (cloudData && cloudData.updatedAt) ? new Date(cloudData.updatedAt).getTime() : 0;
          const lastSyncTime = lastSyncStr ? new Date(lastSyncStr).getTime() : 0;

          const localCount = games.value ? games.value.length : 0;
          const localColCount = collectionGames.value ? collectionGames.value.length : 0;
          const localTotal = localCount + localColCount;
          const cloudCount = (cloudData && Array.isArray(cloudData.games)) ? cloudData.games.length : 0;
          const cloudColCount = (cloudData && Array.isArray(cloudData.collection)) ? cloudData.collection.length : 0;
          const cloudTotal = cloudCount + cloudColCount;

          console.log('[CloudSync] Checagem de sincronização:', {
            cloudUpdatedAt: cloudData?.updatedAt,
            cloudCount,
            cloudColCount,
            localUpdatedAt: localUpdatedAtStr,
            localCount,
            localColCount,
            lastSync: lastSyncStr,
            localHasPending,
            isManual
          });

          // Cenário 1: Nuvem vazia e Navegador local tem jogos ou coleção -> Faz upload inicial para a nuvem
          if ((!cloudData || cloudTotal === 0) && localTotal > 0) {
            isCloudSyncing.value = false;
            await syncToCloud(isManual);
            return;
          }

          // Cenário 2: Navegador local vazio e Nuvem tem jogos ou coleção -> Baixa da nuvem
          if (localTotal === 0 && cloudTotal > 0) {
            isCloudSyncing.value = false;
            await syncFromCloud(false, cloudData);
            if (!silent) {
              showToast(`Seus dados foram restaurados da nuvem (${formatCloudCountsSummary(cloudCount, cloudColCount)})!`, 'success');
            }
            return;
          }

          // Cenário 3: Versão na nuvem possui atualizações (enviadas por outro dispositivo, ex: PC)
          const cloudHasUpdates = Boolean(cloudData && cloudTotal > 0 && (
            (lastSyncTime > 0 && cloudTime > (lastSyncTime + 1000)) ||
            (cloudTime > (localTime + 1000)) ||
            (lastSyncTime === 0)
          ));

          if (cloudHasUpdates) {
            // Se o dispositivo local NÃO tem edições pendentes do usuário,
            // ou se o timestamp da nuvem for mais recente ou igual ao local:
            if (!localHasPending || cloudTime >= localTime) {
              console.log(`[CloudSync] Nuvem (${cloudData.updatedAt}) possui atualizações mais recentes. Baixando dados para este dispositivo...`);
              isCloudSyncing.value = false;
              await syncFromCloud(false, cloudData);
              if (!silent) {
                showToast(`Biblioteca sincronizada com a nuvem (${formatCloudCountsSummary(cloudCount, cloudColCount)})!`, 'success');
              }
              return;
            }
          }

          // Cenário 4: Versão local é MAIS RECENTE e possui alterações pendentes feitas pelo usuário
          if (localHasPending && (localTime > (cloudTime + 1000) || cloudTotal === 0)) {
            console.log(`[CloudSync] Versão local (${localUpdatedAtStr}) possui alterações pendentes. Enviando para a nuvem...`);
            isCloudSyncing.value = false;
            await syncToCloud(isManual);
            return;
          }

          // Cenário 5: Já estão perfeitamente sincronizados
          lastCloudSync.value = cloudData?.updatedAt || new Date().toISOString();
          if (isManual) {
            showToast('Sua biblioteca já está sincronizada com a versão mais recente da nuvem!', 'info');
          }
        } catch (err) {
          console.error('[CloudSync] Erro na sincronização inteligente:', err);
          if (isManual) {
            showToast(err.message || 'Erro ao sincronizar com a nuvem.', 'error');
          }
        } finally {
          isCloudSyncing.value = false;
          nextTick(() => refreshLucideIcons());
        }
      };

      let _cloudSyncDebounceTimer = null;
      const debouncedCloudSync = () => {
        if (isPublicViewMode.value) return;
        if (!cloudUser.value || !cloudAutoSyncEnabled.value) return;
        const hasAnyLocalData = Boolean(
          (games.value && games.value.length > 0) ||
          (collectionGames.value && collectionGames.value.length > 0)
        );
        if (!hasAnyLocalData) return;
        if (_cloudSyncDebounceTimer) clearTimeout(_cloudSyncDebounceTimer);
        _cloudSyncDebounceTimer = setTimeout(() => {
          checkAndSyncCloud({ isManual: false, silent: true });
        }, 1500);
      };

      const applyAuthDisplayNameIfDefault = (authUser) => {
        if (!authUser || !authUser.user_metadata) return;
        const metaName = String(authUser.user_metadata.display_name || '').trim().slice(0, 40);
        if (!metaName) return;

        let changed = false;
        const curName = String((userProfile.value && userProfile.value.name) || '').trim();
        const curNick = String((userProfile.value && userProfile.value.nickname) || '').trim();

        if (!curName || curName === 'Jogador') {
          userProfile.value = { ...userProfile.value, name: metaName };
          changed = true;
        }
        if (!curNick || curNick === 'Gamer Master') {
          userProfile.value = { ...userProfile.value, nickname: metaName };
          changed = true;
        }

        if (changed && StorageService) {
          StorageService.saveUserProfile(userProfile.value);
        }
      };

      const initSupabaseAuth = async () => {
        if (!window.SupabaseService) return;
        try {
          const user = await window.SupabaseService.getCurrentUser();
          if (user) {
            cloudUser.value = user;
            lastCloudSync.value = window.SupabaseService.getLastSyncTime();

            // Sincronização inteligente bidirecional: verifica qual versão é mais recente
            await checkAndSyncCloud({ isManual: false, silent: true });
            applyAuthDisplayNameIfDefault(user);
            syncSocialProfileQuietly();
            loadActivityFollowSummary();
            checkMyBanStatus();
            checkAndAutoPublishCurrentRelease();
            refreshPendingReportsBadge();
          }

          window.SupabaseService.onAuthStateChange(async (event, session) => {
            if (event === 'PASSWORD_RECOVERY') {
              cloudUser.value = session ? session.user : null;
              cloudModalTab.value = 'reset_password';
              isCloudModalOpen.value = true;
              showToast('Link de recuperação verificado! Defina sua nova senha.', 'info');
              nextTick(() => refreshLucideIcons());
            } else if (event === 'SIGNED_IN') {
              if (isCloudLoading.value) return; // Evita corrida com o fluxo de loginCloudUser
              cloudUser.value = session ? session.user : null;
              lastCloudSync.value = window.SupabaseService.getLastSyncTime();
              if (cloudUser.value && !isCloudSyncing.value) {
                await checkAndSyncCloud({ isManual: false, silent: true });
                applyAuthDisplayNameIfDefault(cloudUser.value);
                syncSocialProfileQuietly();
                loadActivityFollowSummary();
              }
              refreshLucideIcons();
            } else if (event === 'SIGNED_OUT') {
              cloudUser.value = null;
              followingUserIds.value = [];
              followersCount.value = 0;
              followingCount.value = 0;
              myBanStatus.value = { banned: false, reason: '', bannedAt: null };
              moderationPendingCount.value = 0;
              isModerationPanelOpen.value = false;
              refreshLucideIcons();
            }
          });
        } catch (e) {
          console.warn('Erro ao inicializar auth Supabase:', e);
        }
      };

      const loginCloudUser = async () => {
        cloudErrorMessage.value = '';
        cloudSuccessMessage.value = '';
        const email = (cloudAuthForm.value.email || '').trim();
        const password = cloudAuthForm.value.password || '';

        if (!email || !password) {
          cloudErrorMessage.value = 'Por favor, informe seu e-mail e senha.';
          return;
        }

        if (!window.SupabaseService) {
          cloudErrorMessage.value = 'Serviço Supabase não carregado.';
          return;
        }

        isCloudLoading.value = true;
        try {
          const data = await window.SupabaseService.signIn(email, password);
          cloudUser.value = data.user;
          cloudAuthForm.value.password = '';
          cloudAuthForm.value.confirmPassword = '';

          // 1. Carrega imediatamente os dados da nuvem do usuário
          const cloudData = await window.SupabaseService.loadUserData(data.user.id);
          const wasViewingOther = isPublicViewMode.value;
          const loggedIntoViewedSelf = wasViewingOther && publicProfileUserId.value && String(publicProfileUserId.value) === String(data.user.id);

          if (loggedIntoViewedSelf) {
            isPublicViewMode.value = false;
            ownAccountSnapshot.value = null;
            publicProfileIdentifier.value = '';
            publicProfileOwnerName.value = '';
            publicProfileUserId.value = '';
            publicProfileHandle.value = '';
          }

          if (wasViewingOther && !loggedIntoViewedSelf) {
            // Logou enquanto via o perfil de outra pessoa -> salva dados próprios no snapshot e mantém a tela atual!
            if (cloudData && StorageService) {
              StorageService.applyCloudData(cloudData);
            }
            const ownGames = StorageService ? StorageService.loadGames() : (Array.isArray(cloudData?.games) ? cloudData.games : []);
            const ownCol = StorageService ? StorageService.loadCollection() : (Array.isArray(cloudData?.collection) ? cloudData.collection : []);
            const ownProf = StorageService ? StorageService.loadUserProfile() : (cloudData?.profile || { ...DEFAULT_PROFILE });
            const ownCats = StorageService ? StorageService.getPlayingCategories() : (Array.isArray(cloudData?.playingCategories) ? cloudData.playingCategories : []);
            collectionGames.value = [];
            ownAccountSnapshot.value = {
              games: ownGames,
              collectionGames: ownCol,
              userProfile: ownProf,
              playingCategories: ownCats,
              returnPage: 'library',
              returnHeroTab: 'finished'
            };
            lastCloudSync.value = (cloudData && cloudData.updatedAt) ? cloudData.updatedAt : new Date().toISOString();
            isCloudModalOpen.value = false;
            showToast(`Bem-vindo! Você agora está logado visualizando @${publicProfileHandle.value || publicProfileOwnerName.value}.`, 'success');
            if (window.FeedService) {
              window.FeedService.syncSocialProfile(data.user, ownProf).catch(() => {});
            }
            loadActivityFollowSummary();
            checkMyBanStatus();
            checkAndAutoPublishCurrentRelease();
            refreshPendingReportsBadge();
            return;
          }

          const localCount = games.value ? games.value.length : 0;
          const localColCount = collectionGames.value ? collectionGames.value.length : 0;
          const localTotal = localCount + localColCount;
          const cloudCount = (cloudData && Array.isArray(cloudData.games)) ? cloudData.games.length : 0;
          const cloudColCount = (cloudData && Array.isArray(cloudData.collection)) ? cloudData.collection.length : 0;
          const cloudTotal = cloudCount + cloudColCount;

          if (cloudData && cloudTotal > 0) {
            // Nuvem tem dados -> aplica diretamente na biblioteca local
            isApplyingCloudSync = true;
            try {
              if (StorageService) {
                StorageService.applyCloudData(cloudData);
                loadActiveProfileData();
              } else {
                if (Array.isArray(cloudData.games)) games.value = cloudData.games;
                if (Array.isArray(cloudData.collection)) collectionGames.value = cloudData.collection;
                if (cloudData.profile) userProfile.value = cloudData.profile;
                if (cloudData.settings) settings.value = { ...settings.value, ...cloudData.settings };
                if (Array.isArray(cloudData.playingCategories)) playingCategories.value = cloudData.playingCategories;
              }
              refreshStorageInfo();
              const syncTime = cloudData.updatedAt || new Date().toISOString();
              lastCloudSync.value = syncTime;
              showToast(`Bem-vindo, ${email}! Dados sincronizados da nuvem (${formatCloudCountsSummary(cloudCount, cloudColCount)}).`, 'success');
            } finally {
              setTimeout(() => {
                isApplyingCloudSync = false;
              }, 400);
            }
          } else if (localTotal > 0 && (!cloudData || cloudTotal === 0)) {
            // Nuvem vazia e dispositivo local possui jogos ou coleção -> primeiro backup
            await syncToCloud(false);
            showToast(`Bem-vindo, ${email}! Seus dados locais (${formatCloudCountsSummary(localCount, localColCount)}) foram enviados para a nuvem.`, 'success');
          } else {
            showToast(`Bem-vindo, ${email}! Conectado ao Supabase.`, 'success');
          }

          applyAuthDisplayNameIfDefault(data.user);
          cloudModalTab.value = 'account';
          syncSocialProfileQuietly();
          loadActivityFollowSummary();
          checkAndAutoPublishCurrentRelease();
        } catch (err) {
          cloudErrorMessage.value = err.message || 'Erro ao realizar login.';
        } finally {
          isCloudLoading.value = false;
          nextTick(() => refreshLucideIcons());
        }
      };

      const registerCloudUser = async () => {
        cloudErrorMessage.value = '';
        cloudSuccessMessage.value = '';
        const displayName = (cloudAuthForm.value.displayName || '').trim().slice(0, 40);
        const email = (cloudAuthForm.value.email || '').trim();
        const password = cloudAuthForm.value.password || '';
        const confirmPassword = cloudAuthForm.value.confirmPassword || '';

        if (!displayName || displayName.length < 2) {
          cloudErrorMessage.value = 'Por favor, informe seu nome de usuário (mínimo 2 caracteres).';
          return;
        }

        if (!email || !password) {
          cloudErrorMessage.value = 'Por favor, informe e-mail e senha.';
          return;
        }

        if (password.length < 6) {
          cloudErrorMessage.value = 'A senha deve conter no mínimo 6 caracteres.';
          return;
        }

        if (password !== confirmPassword) {
          cloudErrorMessage.value = 'As senhas não coincidem.';
          return;
        }

        if (!cloudAuthForm.value.acceptPrivacyPolicy) {
          cloudErrorMessage.value = 'Para criar sua conta, marque que você concorda com a Política de Privacidade e Termos de Uso.';
          return;
        }

        if (!window.SupabaseService) {
          cloudErrorMessage.value = 'Serviço Supabase não carregado.';
          return;
        }

        isCloudLoading.value = true;
        try {
          const data = await window.SupabaseService.signUp(email, password, displayName);
          cloudAuthForm.value.password = '';
          cloudAuthForm.value.confirmPassword = '';
          cloudAuthForm.value.displayName = '';

          // Aplica o nome escolhido ao perfil local (se ainda estiver com valores padrão)
          const curName = String((userProfile.value && userProfile.value.name) || '').trim();
          const curNick = String((userProfile.value && userProfile.value.nickname) || '').trim();
          userProfile.value = {
            ...userProfile.value,
            name: (!curName || curName === 'Jogador') ? displayName : curName,
            nickname: (!curNick || curNick === 'Gamer Master') ? displayName : curNick
          };
          if (StorageService) {
            StorageService.saveUserProfile(userProfile.value);
          }

          if (data && data.user && data.session) {
            cloudUser.value = data.user;
            // Faz upload imediato dos dados locais atuais para o banco
            await syncToCloud(false);
            syncSocialProfileQuietly();
            loadActivityFollowSummary();
            cloudModalTab.value = 'account';
            showToast(`Bem-vindo, ${displayName}! Sua conta foi criada com sucesso.`, 'success');
          } else {
            // Supabase exigiu confirmação de e-mail: ainda não existe sessão JWT ativa
            cloudUser.value = null;
            cloudSuccessMessage.value = `Conta criada para ${displayName}! Enviamos um link de confirmação para "${email}". Confirme seu e-mail (confira também a caixa de spam) e depois entre na sua conta para postar, seguir e dar Nota 11.`;
            showToast('Conta criada! Confirme seu e-mail antes de entrar.', 'info');
          }
        } catch (err) {
          cloudErrorMessage.value = err.message || 'Erro ao criar conta.';
        } finally {
          isCloudLoading.value = false;
          nextTick(() => refreshLucideIcons());
        }
      };

      const openPrivacyModal = () => {
        isPrivacyModalOpen.value = true;
        nextTick(() => refreshLucideIcons());
      };

      const closePrivacyModal = () => {
        isPrivacyModalOpen.value = false;
      };

      const deleteOwnCloudAccountData = async () => {
        if (!cloudUser.value || !window.SupabaseService || isDeletingOwnCloudData.value) return;
        const step1 = confirm(
          'LGPD — Exclusão de Dados na Nuvem:\n\nIsso apagará permanentemente na nuvem sua Biblioteca, Coleção, Perfil Público, Posts da Atividade, Curtidas e Seguidores.\n\nDica: se quiser guardar uma cópia antes, faça um Backup JSON.\n\nDeseja continuar?'
        );
        if (!step1) return;

        const typed = prompt('Para confirmar a exclusão definitiva dos seus dados na nuvem, digite EXCLUIR:');
        if (String(typed || '').trim().toUpperCase() !== 'EXCLUIR') {
          showToast('Exclusão cancelada.', 'info');
          return;
        }

        isDeletingOwnCloudData.value = true;
        try {
          await window.SupabaseService.deleteMyAccountData();
          await window.SupabaseService.signOut();
          cloudUser.value = null;
          followingUserIds.value = [];
          followersCount.value = 0;
          followingCount.value = 0;
          myBanStatus.value = { banned: false, reason: '', bannedAt: null };
          isCloudModalOpen.value = false;
          cloudModalTab.value = 'login';
          showToast('Todos os seus dados na nuvem foram apagados e sua sessão foi encerrada.', 'success');
        } catch (err) {
          showToast(err.message || 'Erro ao apagar seus dados na nuvem.', 'error');
        } finally {
          isDeletingOwnCloudData.value = false;
          nextTick(() => refreshLucideIcons());
        }
      };

      const logoutCloudUser = async () => {
        if (!window.SupabaseService) return;
        isCloudLoading.value = true;
        try {
          await window.SupabaseService.signOut();
          cloudUser.value = null;
          followingUserIds.value = [];
          followersCount.value = 0;
          followingCount.value = 0;
          cloudModalTab.value = 'login';
          showToast('Sessão encerrada. Seus dados locais continuam seguros!', 'info');
        } catch (err) {
          showToast(err.message || 'Erro ao sair.', 'error');
        } finally {
          isCloudLoading.value = false;
          nextTick(() => refreshLucideIcons());
        }
      };

      const requestPasswordReset = async () => {
        cloudErrorMessage.value = '';
        cloudSuccessMessage.value = '';
        const email = (cloudAuthForm.value.email || '').trim();

        if (!email) {
          cloudErrorMessage.value = 'Digite o e-mail cadastrado para recuperar sua senha.';
          return;
        }

        if (!window.SupabaseService) {
          cloudErrorMessage.value = 'Serviço Supabase não carregado.';
          return;
        }

        isCloudLoading.value = true;
        try {
          await window.SupabaseService.resetPasswordForEmail(email);
          cloudSuccessMessage.value = `Enviamos um link de recuperação para "${email}". Verifique sua caixa de entrada e spam.`;
        } catch (err) {
          cloudErrorMessage.value = err.message || 'Erro ao solicitar recuperação de senha.';
        } finally {
          isCloudLoading.value = false;
          nextTick(() => refreshLucideIcons());
        }
      };

      const updateUserPassword = async () => {
        cloudErrorMessage.value = '';
        cloudSuccessMessage.value = '';
        const p1 = cloudChangePasswordForm.value.password || '';
        const p2 = cloudChangePasswordForm.value.confirmPassword || '';

        if (!p1 || p1.length < 6) {
          cloudErrorMessage.value = 'A nova senha deve ter no mínimo 6 caracteres.';
          return;
        }

        if (p1 !== p2) {
          cloudErrorMessage.value = 'A confirmação de senha não coincide.';
          return;
        }

        if (!window.SupabaseService) {
          cloudErrorMessage.value = 'Serviço Supabase não carregado.';
          return;
        }

        isCloudLoading.value = true;
        try {
          await window.SupabaseService.updatePassword(p1);
          cloudChangePasswordForm.value.password = '';
          cloudChangePasswordForm.value.confirmPassword = '';
          cloudSuccessMessage.value = 'Senha alterada com sucesso!';
          showToast('Sua senha foi alterada com sucesso!', 'success');
        } catch (err) {
          cloudErrorMessage.value = err.message || 'Erro ao alterar senha.';
        } finally {
          isCloudLoading.value = false;
          nextTick(() => refreshLucideIcons());
        }
      };

      const saveNewPasswordFromReset = async () => {
        cloudErrorMessage.value = '';
        cloudSuccessMessage.value = '';
        const p1 = cloudResetForm.value.password || '';
        const p2 = cloudResetForm.value.confirmPassword || '';

        if (!p1 || p1.length < 6) {
          cloudErrorMessage.value = 'A nova senha deve ter no mínimo 6 caracteres.';
          return;
        }

        if (p1 !== p2) {
          cloudErrorMessage.value = 'As senhas não coincidem.';
          return;
        }

        if (!window.SupabaseService) {
          cloudErrorMessage.value = 'Serviço Supabase não carregado.';
          return;
        }

        isCloudLoading.value = true;
        try {
          await window.SupabaseService.updatePassword(p1);
          cloudResetForm.value.password = '';
          cloudResetForm.value.confirmPassword = '';
          cloudModalTab.value = cloudUser.value ? 'account' : 'login';
          showToast('Senha redefinida com sucesso! Você já pode entrar.', 'success');
        } catch (err) {
          cloudErrorMessage.value = err.message || 'Erro ao salvar nova senha.';
        } finally {
          isCloudLoading.value = false;
          nextTick(() => refreshLucideIcons());
        }
      };

      const testAndSaveCloudConfig = async () => {
        cloudErrorMessage.value = '';
        cloudSuccessMessage.value = '';
        const url = (cloudConfigForm.value.url || '').trim();
        const key = (cloudConfigForm.value.anonKey || '').trim();

        if (!url || !key) {
          cloudErrorMessage.value = 'Informe a URL e a Anon Key do Supabase.';
          return;
        }

        cloudConfigForm.value.isTesting = true;
        try {
          const testRes = await window.SupabaseService.testConnection(url, key);
          if (testRes.success) {
            window.SupabaseService.saveConfig(url, key);
            cloudConfigForm.value.testResult = { success: true, message: 'Conexão estabelecida com sucesso!' };
            cloudSuccessMessage.value = 'Configurações salvas e conexão verificada com sucesso!';
            showToast('Supabase conectado com sucesso!', 'success');
            await initSupabaseAuth();
          } else {
            cloudConfigForm.value.testResult = { success: false, message: testRes.message };
            cloudErrorMessage.value = testRes.message;
          }
        } catch (err) {
          cloudErrorMessage.value = err.message || 'Falha ao testar conexão.';
        } finally {
          cloudConfigForm.value.isTesting = false;
          nextTick(() => refreshLucideIcons());
        }
      };

      const toggleCloudAutoSync = () => {
        cloudAutoSyncEnabled.value = !cloudAutoSyncEnabled.value;
        localStorage.setItem('nota11_cloud_autosync', cloudAutoSyncEnabled.value ? 'true' : 'false');
        if (cloudAutoSyncEnabled.value) {
          showToast('Sincronização automática ativada.', 'info');
        } else {
          showToast('Sincronização automática desativada.', 'info');
        }
      };

      return {
        getAdaptiveKpiClass,
        // Estado de Visão e Layout
        activePage,
        currentGrouping,
        currentLayout,
        currentView,
        yearViewMode,
        selectedYearTab,
        currentCalendarYear,
        isCurrentYear,
        games,
        settings,
        searchQuery,
        platformFilter,
        genreFilter,
        ratingFilter,
        conditionFilter,
        yearFilter,
        sortBy,
        isMobileFilterOpen,
        isZeradosControlsOpen,
        toggleZeradosControls,
        isZeradosStatsOpen,
        toggleZeradosStats,
        isEnrichCatalogModalOpen,
        openEnrichCatalogModal,
        closeEnrichCatalogModal,
        openContextAddGame,
        openContextShareModal,
        isNarrowScreen,
        activeFiltersCount,
        resetAllFilters,
        toasts,
        lastSavedText,
        isSaving,

        userProfile,
        isProfileOpen,
        isEditProfileOpen,
        isResetProfileConfirmOpen,
        editProfileForm,
        openProfileModal,
        openEditProfileModal,
        openResetProfileConfirm,
        confirmResetProfile,
        saveProfile,
        handleAvatarUpload,
        handleBannerUpload,
        startBannerDrag,
        setBannerPositionPreset,
        getSocialUrl,
        getSocialDisplay,
        hasSocialLinks,

        // Nichos da Página de Perfil
        isTop5ModalOpen,
        top5SelectedIds,
        top5SelectedGames,
        top5SearchQuery,
        filteredMasterpieceGamesForTop5,
        profileTop5Games,
        openTop5Modal,
        closeTop5Modal,
        toggleTop5Game,
        isTop5GameSelected,
        getTop5GameRank,
        moveTop5Game,
        removeTop5Game,
        saveTop5Modal,

        isConsolesModalOpen,
        consolesFormText,
        openConsolesModal,
        closeConsolesModal,
        fillConsolesTemplate,
        saveConsolesModal,
        formattedConsoleLines,

        isSetupModalOpen,
        setupFormText,
        openSetupModal,
        closeSetupModal,
        fillSetupTemplate,
        saveSetupModal,
        formattedSetupLines,

        // Menu Unificado de Ferramentas & Armazenamento
        isToolsMenuOpen,
        toggleToolsMenu,
        closeToolsMenu,
        isNowPlayingMenuOpen,
        toggleNowPlayingMenu,
        closeNowPlayingMenu,
        storageInfo,
        refreshStorageInfo,

        // Modais
        closeAllModals,
        isAddEditOpen,
        isQuickFinishOpen,
        isBackupOpen,
        isDeleteConfirmOpen,
        isDetailOpen,
        isClearAllModalOpen,
        isScraperModalOpen,
        isScraperPickerOpen,
        isShareModalOpen,
        isAboutOpen,
        appVersion,
        appVersionDisplay,
        openAboutModal,
        closeAboutModal,
        openExternalUrl,

        // Compartilhamento & Snapshots (.PNG)
        shareSnapshotType,
        shareSelectedYear,
        shareSelectedMonth,
        shareSelectedGameId,
        shareFinishedGamesOptions,
        shareSelectedGame,
        shareGameStats,
        getRatingVerdictLabel,
        isFinishSharePromptOpen,
        recentlyFinishedGame,
        openFinishSharePrompt,
        closeFinishSharePrompt,
        confirmFinishShareAndOpen,
        openGameShareModal,
        shareAvailableYears,
        shareAvailableMonths,
        getYearGameCount,
        setShareCurrentMonth,
        setSharePreviousMonth,
        setShareFullYear,
        isShareCurrentMonthActive,
        isSharePreviousMonthActive,
        MONTH_NAMES,
        shareTheme,
        shareShowStats,
        shareShowProfile,
        shareShowDates,
        shareShowHighlights,
        shareFormat,
        setShareFormat,
        storyGridClass,
        isGeneratingSnapshot,
        snapshotCoverMap,
        isPreloadingSnapshotCovers,
        getSnapshotCover,
        getSnapshotAvatar,
        shareGamesList,
        shareYearStats,
        openShareModal,
        closeShareModal,
        getSnapshotTitle,
        downloadSnapshotPng,
        copySnapshotToClipboard,
        shareNativeSnapshot,
        snapshotPreviewScale,
        snapshotScaledHeight,
        canNativeShareFiles,
        readySnapshotFile,
        readySnapshotUrl,
        snapshotNeedsGestureTap,
        updateSnapshotPreviewScale,

        // Retrospectiva Anual (Stories 1080×1920 Multi-Telas)
        isRetrospectivaOpen,
        retroYear,
        retroSortMode,
        retroTheme,
        retroSlideIndex,
        retroPreviewScale,
        retroShowSafeGuides,
        isRetroExportCapturing,
        isRetroGenerating,
        retroProgressText,
        isPreloadingRetroCovers,
        isDecemberSeason,
        retroAvailableYears,
        retroYearGamesRaw,
        retroSortedGames,
        retroSortModeLabel,
        retroStats,
        retroSlides,
        currentRetroSlide,
        retroUserDisplayName,
        retroIntroHeadlineParts,
        retroAmbientCovers,
        retroFeaturedStripCovers,
        getRetroCover,
        getRetroAvatar,
        getRetroRatingBadgeClass,
        getRetroConditionBadge,
        formatRetroGameHours,
        openRetrospectivaModal,
        isRetroFeedComposerOpen,
        retroFeedCaption,
        isPublishingRetroToFeed,
        expandedRetroPostIds,
        toggleRetroPostGamesExpanded,
        openRetroFeedComposer,
        publishRetrospectivaToFeed,
        closeRetrospectivaModal,
        prevRetroSlide,
        nextRetroSlide,
        goToRetroSlide,
        onRetroTouchStart,
        onRetroTouchEnd,
        updateRetroPreviewScale,
        downloadCurrentRetroSlide,
        shareCurrentRetroSlide,
        downloadAllRetroSlidesZip,
        shareAllRetroSlidesNative,

        // Aba Coleção + Importação em Massa + Roleta de Jogos (Etapa 1)
        COLLECTION_STORES,
        collectionGames,
        collectionSearch,
        collectionPlatformFilter,
        collectionStoreFilter,
        collectionStatusFilter,
        collectionSort,
        collectionVisibleLimit,
        collectionLayout,
        setCollectionLayout,
        isCollectionClearConfirmOpen,
        openClearCollectionConfirm,
        closeClearCollectionConfirm,
        confirmClearAllCollection,
        collectionAvailablePlatforms,
        collectionAvailableStores,
        collectionStats,
        filteredCollectionGames,
        visibleCollectionGames,
        hasMoreCollectionGames,
        loadMoreCollectionGames,
        resetCollectionFilters,
        getCollectionLibraryStatus,
        getCollectionCoverUrl,
        isCollectionFormOpen,
        isCollectionEditMode,
        collectionForm,
        collectionCoverSearchLoading,
        collectionCoverCandidates,
        openCollectionAddModal,
        openCollectionEditModal,
        closeCollectionFormModal,
        searchCollectionCover,
        selectCollectionCoverCandidate,
        saveCollectionForm,
        deleteCollectionItem,
        sendCollectionGameToLibrary,
        isCollectionImportOpen,
        collectionImportMode,
        collectionImportText,
        collectionImportDefaultPlatform,
        collectionImportDefaultStore,
        collectionImportSkipDuplicates,
        collectionImportPreview,
        collectionImportStats,
        collectionImportFileName,
        openCollectionImportModal,
        closeCollectionImportModal,
        setCollectionImportMode,
        steamImportProfile,
        steamImportApiKey,
        gogImportUsername,
        isStoreSyncLoading,
        storeSyncLoadingText,
        storeSyncStatusMsg,
        storeSyncErrorMsg,
        storeSyncNeedsDeploy,
        storeProxyStatus,
        checkStoreProxyStatus,
        fetchSteamCollectionPreview,
        fetchGogCollectionPreview,
        handleCollectionFileUpload,
        confirmCollectionImport,
        isCollectionEnrichingCovers,
        collectionEnrichProgress,
        startCollectionCoverEnrich,
        cancelCollectionCoverEnrich,
        isRouletteOpen,
        roulettePlatformFilter,
        rouletteStoreFilter,
        rouletteExcludeFinished,
        rouletteExcludePlaying,
        rouletteExcludeBacklog,
        rouletteEligibleGames,
        isRouletteSpinning,
        rouletteCurrentItem,
        rouletteWinner,
        openRouletteModal,
        closeRouletteModal,
        spinRoulette,
        handleCoverFileUpload,
        handleCoverPaste,

        // Formulários, Rascunho & Scraper State
        gameToFinish,
        quickFinishForm,
        isEditMode,
        gameForm,
        hasSavedDraft,
        clearDraftAndReset,
        getPcSubcategory,
        setPcSubcategory,
        setQuickFinishPcSubcategory,
        gameToDelete,
        detailGame,
        activeBackupTab,
        defaultPlatforms,
        scraperForm,
        scraperState,
        singleScraperState,

        // Computadas
        nowPlayingGames,
        finishedGames,
        filteredFinishedGames,
        masterpieceGames,
        displayedMasterpieceGames,
        isMasterpieceExpanded,
        toggleMasterpieceExpanded,
        stats,
        availablePlatforms,
        availableGenres,
        availableYears,
        completionConditions,

        // Visão por Ano & Estatísticas
        yearlyStatsList,
        selectedYearStats,
        selectedYearGames,
        statsOverview,
        platformDistribution,
        genreDistribution,
        ratingDistribution,
        conditionDistribution,
        topLongestGames,

        // Métodos de Navegação
        setActivePage,
        selectYearTab,
        navigateToYear,

        // Métodos
        openQuickFinish,
        confirmQuickFinish,
        openAddGame,
        openEditGame,
        saveGameForm,
        toggleNowPlayingStatus,
        removeFromNowPlaying,
        isPickFinishedGameOpen,
        pickFinishedSearchQuery,
        openPickFinishedGameModal,
        finishedGamesForPicker,
        onStatusChange,
        onCompletionDateChange,
        onToggleReleaseDateOnly,
        setGameUnknownDate,
        setFormDateMode,
        isGameReleaseDateOnly,
        isGameYearOnly,
        openGoogleImages,
        openDeleteConfirm,
        confirmDelete,
        openDetail,
        exportCsv,
        handleCsvUpload,
        exportJsonBackup,
        handleJsonUpload,
        restoreSampleData,
        openClearAllModal,
        confirmClearAll,
        showToast,
        removeToast,
        formatDate,
        formatPlaytime,
        parsePlaytimeToHours,
        hasPlaytime,
        getRatingBadgeClass,
        getRatingBtnClass,
        getPlatformBadgeColor,
        getConditionBadgeClass,
        getConditionIcon,
        handleImageError,
        refreshLucideIcons,
        parseGameGenres,
        filterBySpecificGenre,

        // Proteção contra fechamento acidental de modais
        handleModalBackdropMouseDown,
        handleModalBackdropClick,

        // ScreenScraper / IGDB Métodos
        openScraperModal,
        openGenreReviewModal,
        saveScraperCredentials,
        startBatchScrape,
        cancelBatchScrape,
        searchSingleGameScreenScraper,
        openAndSearchFromGameForm,
        onScraperQueryInput,
        submitScraperModalSearch,
        fetchFromIgdbById,
        isFetchingIgdbId,
        applyScraperCover,
        handleCoverPickerImageError,

        // Identificação de Rejogados / Replay
        isGameReplay,
        getReplayLabel,

        // Plataformas, Portáteis, Platinados, Rejogados, Early Access & Duplicados
        platformCategories,
        isPcPlatform,
        isGameHandheld,
        onlyHandheldFilter,
        onlyPlatinumFilter,
        onlyReplayFilter,
        onlyEarlyAccessFilter,
        onlyRecompFilter,
        onlyDuplicatesFilter,
        isGameDuplicate,
        duplicateGameIds,

        // Visualização Tabela & Ordenação
        hideTableCovers,
        toggleTableSort,
        moveGameInList,

        // Drag & Drop Universal, Prioridade e Prateleiras
        draggedGameId,
        draggingVisualId,
        dragOverGameId,
        dragOverPosition,
        justDroppedGameId,
        dragLiveAnnouncement,
        dragOverHeroTab,
        onDropOnHeroTab,
        onGameDragStart,
        onGameDragOver,
        onGameDragLeave,
        onGameDrop,
        onGameDragEnd,
        playingCategories,
        nowPlayingViewMode,
        setNowPlayingViewMode,
        nowPlayingLayout,
        setNowPlayingLayout,
        nowPlayingCardSize,
        setNowPlayingCardSize,
        isNowPlayingLayoutMenuOpen,
        nowPlayingLayoutLabel,
        nowPlayingLayoutIcon,
        toggleNowPlayingLayoutMenu,
        cardZoom,
        onCardZoomChange,
        resetCardZoom,
        playingShelves,
        isManagePlayingCategoriesOpen,
        newCategoryName,
        newCategoryIcon,
        editingCategoryId,
        editingCategoryName,
        draggedNowPlayingGameId,
        dragOverShelfId,
        categoryPresets,
        createPlayingCategory,
        startEditPlayingCategory,
        saveEditPlayingCategory,
        cancelEditPlayingCategory,
        deletePlayingCategory,
        movePlayingCategory,
        getPlayingCategoryName,
        getPlayingCategoryIcon,
        getPlatformIcon,
        getPlatformCustomIcon,
        setGamePlayingCategory,
        openAddGameWithCategory,
        draggedNowPlayingIndex,
        dragOverNowPlayingIndex,
        onNowPlayingDragStart,
        onNowPlayingDragOver,
        onNowPlayingDragEnter,
        onNowPlayingDragLeave,
        onNowPlayingDrop,
        onShelfDragOver,
        onShelfDragLeave,
        onShelfDrop,
        onNowPlayingDragEnd,
        getPriorityMeta,
        setGamePriority,
        cycleGamePriority,

        // HowLongToBeat (HLTB)
        isHltbModalOpen,
        isHltbSyncing,
        isHltbSingleLoading,
        hltbSyncFinished,
        hltbProgressPercent,
        hltbCurrentGameTitle,
        hltbStats,
        hltbSyncLogs,
        hltbEligibleGames,
        hltbEligibleCount,
        hltbConnectionStatus,
        openHltbModal,
        startHltbSync,
        cancelHltbSync,
        fetchHltbForSingleGame,

        // Backlog (Hero Tab, Métodos & HLTB Sync)
        heroTab,
        setHeroTab,
        backlogGames,
        backlogEligibleGames,
        backlogStats,
        backlogLayout,
        setBacklogLayout,
        backlogCardSize,
        setBacklogCardSize,
        isBacklogLayoutMenuOpen,
        backlogLayoutLabel,
        backlogLayoutIcon,
        toggleBacklogLayoutMenu,
        startPlayingBacklogGame,
        moveToBacklog,
        moveBacklogGame,
        isBacklogHltbSyncing,
        fetchHltbForBacklogGame,
        syncAllBacklogHltb,

        // Nuvem & Supabase (Autenticação, Sincronização e Recuperação)
        isCloudModalOpen,
        isPrivacyModalOpen,
        isDeletingOwnCloudData,
        openPrivacyModal,
        closePrivacyModal,
        deleteOwnCloudAccountData,
        cloudModalTab,
        landingAuthTab,
        hasEnteredLocalGuestMode,
        isGuestHeaderMode,
        isLandingScreen,
        setLandingAuthTab,
        focusLandingAuth,
        enterLocalGuestMode,
        cloudUser,
        isCloudLoading,
        isCloudSyncing,
        lastCloudSync,
        cloudAutoSyncEnabled,
        cloudErrorMessage,
        cloudSuccessMessage,
        cloudAuthForm,
        cloudResetForm,
        cloudChangePasswordForm,
        cloudConfigForm,
        openCloudModal,
        closeCloudModal,
        continueWithoutLogin,
        loginCloudUser,
        registerCloudUser,
        logoutCloudUser,
        requestPasswordReset,
        updateUserPassword,
        saveNewPasswordFromReset,
        testAndSaveCloudConfig,
        syncToCloud,
        syncFromCloud,
        checkAndSyncCloud,
        toggleCloudAutoSync,

        // Perfil Público / Visualização de Outro Jogador
        isPublicViewMode,
        isVisitorPublicView,
        isLoggedInViewingOther,
        headerUserProfile,
        publicProfileIdentifier,
        publicProfileOwnerName,
        publicProfileUserId,
        publicProfileHandle,
        isPublicLoading,
        publicProfileError,
        ownAppUrl,
        publicProfileShareUrl,
        publicProfileQueryUrl,
        copyPublicProfileUrl,
        loadPublicProfile,
        openUserProfileInApp,
        exitViewedProfile,
        navigateOwnPage,
        switchViewedProfilePage,

        // Feed "Atividade" (Social: Global / Seguindo, Posts 1000 chars, Curtida Nota 11)
        ACTIVITY_MAX_CHARS,
        ACTIVITY_RELEASE_MAX_CHARS,
        activitySubTab,
        activityPosts,
        visibleActivityPosts,
        isActivityLoading,
        isActivityLoadingMore,
        activityHasMore,
        activitySchemaMissing,
        activityError,
        activityComposerText,
        activityComposerIsRelease,
        activityCurrentMaxChars,
        activityCharCount,
        activityCharsRemaining,
        activityAttachedGame,
        activityGameSearchQuery,
        isActivityGamePickerOpen,
        activityAttachableGames,
        isActivityPosting,
        isCurrentUserDeveloper,
        isDeveloperAccount,
        isOfficialAppPost,
        pendingReleaseNote,
        releaseMigrationNeeded,
        isPublishingRelease,
        publishPendingReleaseNow,
        followingUserIds,
        myFollowerIds,
        followersCount,
        followingCount,
        viewedProfileFollowCounts,
        activeProfileFollowUserId,
        activeProfileFollowingCount,
        activeProfileFollowersCount,
        followListModalFollowingCount,
        followListModalFollowersCount,
        isFollowListModalOpen,
        followListModalTab,
        followListTargetUserId,
        followListTargetName,
        followListTargetHandle,
        followListItems,
        filteredFollowListItems,
        isFollowListLoading,
        followListSearch,
        followsMe,
        openFollowListModal,
        setFollowListModalTab,
        closeFollowListModal,
        followBusyMap,
        likeBusyMap,
        mutedUserIds,
        activityUserSearch,
        activitySuggestedUsers,
        isActivitySearchingUsers,
        isAutoShareActivityEnabled,
        isFollowingUser,
        toggleAutoShareActivityDirect,
        loadActivityFeed,
        searchActivityUsers,
        setActivitySubTab,
        attachGameToActivityPost,
        clearAttachedActivityGame,
        publishManualActivityPost,
        toggleNota11Like,
        toggleFollowUser,
        deleteActivityPost,
        muteActivityUser,
        unmuteAllActivityUsers,
        openAuthorPublicProfile,
        formatRelativeTime,
        getActivityEventLabel,

        // Moderação Admin & Denúncia de Posts
        REPORT_REASONS,
        myBanStatus,
        isReportPostModalOpen,
        reportTargetPost,
        reportReason,
        reportDetails,
        isSubmittingReport,
        openReportPostModal,
        closeReportPostModal,
        submitPostReport,
        OFFICIAL_APP_BADGES,
        isModerationPanelOpen,
        moderationTab,
        isModerationLoading,
        moderationNeedsMigration,
        moderationPendingCount,
        moderationReports,
        moderationPosts,
        moderationUsers,
        moderationBanned,
        moderationSearch,
        moderationBusyId,
        modAppPostTitle,
        modAppPostBadge,
        modAppPostContent,
        modAppPostImages,
        modAppPostImageUrlInput,
        isProcessingModPostImage,
        isPublishingModAppPost,
        postImageLightbox,
        openPostImageLightbox,
        closePostImageLightbox,
        handleModAppPostImageUpload,
        addModAppPostImageUrl,
        removeModAppPostImage,
        publishModOfficialAppPost,
        filteredModerationReports,
        filteredModerationPosts,
        filteredModerationUsers,
        openModerationPanel,
        closeModerationPanel,
        loadModerationDashboard,
        modDeletePost,
        modDismissReport,
        modBanUser,
        modUnbanUser,
        modPurgeUser,

        // Edição Massiva
        isBatchEditMode,
        batchOperation,
        selectedBatchGameIds,
        isBatchExecuting,
        isBatchConfirmOpen,
        batchProgress,
        selectedBatchGamesList,
        isAllBatchSelected,
        startBatchEditMode,
        exitBatchEditMode,
        toggleBatchSelect,
        isBatchSelected,
        toggleSelectAllBatch,
        selectBatchAllVisible,
        selectBatchEligible,
        clearBatchSelection,
        openBatchConfirmModal,
        executeBatchOperation,

        // Modo Mobile Adaptativo & Bottom Sheets
        mobileModePref,
        isMobileMode,
        setMobileModePref,
        isZeradosFilterSheetOpen,
        openZeradosFilterSheet,
        closeZeradosFilterSheet,
        mobileActionGame,
        openMobileGameActions,
        closeMobileGameActions,
        openBackupModal,
        deleteGameFromModal,
        finishGameFromDetail
      };
    }
  });

  try {
    app.mount('#app');
  } catch (err) {
    console.error('Erro ao montar o Vue:', err);
    const appEl = document.getElementById('app');
    if (appEl) appEl.removeAttribute('v-cloak');
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}
