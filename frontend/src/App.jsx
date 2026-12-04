// arquivo: frontend/src/App.jsx

import React, { useState, useRef, useEffect } from 'react';
import mammoth from 'mammoth';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import NumberInput from './components/NumberInput';
import ToggleSwitch from './components/ToggleSwitch';
import DragDropOverlay from './components/DragDropOverlay';
import GeradorEscala from './pages/GeradorEscala';
import LeviRoboto from './pages/LeviRoboto';
import Login from './pages/Login';
import GestaoMembros from './pages/GestaoMembros';
import GerenciarPerfil from './pages/GerenciarPerfil';
import GerenciarRepertorio from './pages/GerenciarRepertorio';
import Planejamento from './pages/Planejamento';
import AdminPanel from './pages/AdminPanel';
// Motor 100% local de transposição (instantâneo e funcional offline, inclusive .docx)
import { calcularSequenciaLocal, processarCifraCompleta } from './utils/musicLogic';
import { transporArquivoDocxLocal } from './utils/docxTranspose';
import { Music, Calendar, Users, Bot, Guitar, UserCircle, Settings, LogOut, KeyRound, WifiOff, RefreshCw, CheckCircle2 } from 'lucide-react';
import './App.css';


import { apiFetch } from './services/api';
import { sincronizarEspelhoOffline } from './services/offlineSync';
import { getLastOfflineSync } from './services/offlineCache';


function App() {
  const [activeTab, setActiveTab] = useState('sequence');
  const [interval, setInterval] = useState(1.0);
  const [action, setAction] = useState('Aumentar');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  // Estados da Sequência
  const [sequenceText, setSequenceText] = useState('');
  const [sequenceResult, setSequenceResult] = useState(null);

  // Estados da Cifra
  const [cifraText, setCifraText] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [transposedCifra, setTransposedCifra] = useState('');
  const [isCopied, setIsCopied] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  // Conectividade e sincronização do espelho offline (modo somente leitura sem internet)
  const [isOnline, setIsOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [isSyncingOffline, setIsSyncingOffline] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState(() => getLastOfflineSync());
  const [offlineToast, setOfflineToast] = useState('');
  const offlineToastTimerRef = useRef(null);

  const dragCounter = useRef(0);
  const fileStatusRef = useRef(null);

  const VISITOR_ALLOWED_MODES = ['transpositor', 'repertorio'];

  // Memória da última aba acessada
  const [appMode, setAppMode] = useState(() => localStorage.getItem('lastAppMode') || 'transpositor');
  
  const queryClient = useQueryClient();
  const [isVisitor, setIsVisitor] = useState(false);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    const handleBlockedWrite = () => {
      if (offlineToastTimerRef.current) clearTimeout(offlineToastTimerRef.current);
      setOfflineToast('📡 Sem internet (modo somente leitura). Conecte-se para salvar alterações.');
      offlineToastTimerRef.current = setTimeout(() => setOfflineToast(''), 4200);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('levihub:offline-write-blocked', handleBlockedWrite);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('levihub:offline-write-blocked', handleBlockedWrite);
    };
  }, []);

  useEffect(() => {
    if (isVisitor && !VISITOR_ALLOWED_MODES.includes(appMode)) {
      setAppMode('transpositor');
      return;
    }
    localStorage.setItem('lastAppMode', appMode);
  }, [appMode, isVisitor]);

  // --- BUSCA DO USUÁRIO VIA REACT QUERY ---
  const { data: user, isLoading: isAuthLoading } = useQuery({
    queryKey: ['usuario'],
    queryFn: async () => {
      const res = await apiFetch('/usuario/me');
      if (!res.ok) throw new Error('Não autenticado');
      return res.json();
    },
    retry: false,
    staleTime: 1000 * 60 * 60, // 1 hora
  });

  const executarSincronizacaoOffline = async (
    userObj = user,
    visitorFlag = isVisitor,
    force = false
  ) => {
    if (!navigator.onLine) return;
    setIsSyncingOffline(true);
    try {
      const result = await sincronizarEspelhoOffline({
        isVisitor: visitorFlag,
        user: userObj,
        force,
      });
      if (result?.ok && result.syncedAt) {
        setLastSyncAt(result.syncedAt);
      }
    } finally {
      setIsSyncingOffline(false);
    }
  };

  // Espelha automaticamente os dados para leitura offline (com cooldown de 60 min).
  // Para visitantes, só baixa o catálogo global sob demanda ao abrir o Levi Roboto.
  useEffect(() => {
    if (!isOnline) return;
    if (user && !isVisitor) {
      executarSincronizacaoOffline(user, false, false);
      return;
    }
    if (isVisitor && appMode === 'repertorio') {
      executarSincronizacaoOffline(null, true, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline, user?.id, isVisitor, appMode]);

  const handleLoginAction = (userData) => {
    if (userData === null) {
      setIsVisitor(true);
      setAppMode((prev) => (VISITOR_ALLOWED_MODES.includes(prev) ? prev : 'transpositor'));
    } else {
      queryClient.invalidateQueries(['usuario']); // Força recarregamento da query
      setIsVisitor(false);
    }
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch (e) {
      console.error("Erro no logout remoto", e);
    }
    queryClient.setQueryData(['usuario'], null); // Limpa o cache
    setIsVisitor(false);
  };

  useEffect(() => {
    if (selectedFile && fileStatusRef.current) {
      fileStatusRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [selectedFile]);

  // Função auxiliar para ler arquivos localmente (usada no Fallback)
  const lerArquivoLocal = async (file) => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = async (e) => {
        try {
          if (file.name.endsWith('.docx')) {
            const arrayBuffer = e.target.result;
            const result = await mammoth.extractRawText({ arrayBuffer: arrayBuffer });
            resolve(result.value);
          } else {
            resolve(e.target.result);
          }
        } catch (err) {
          reject(err);
        }
      };
      reader.onerror = (err) => reject(err);
      if (file.name.endsWith('.docx')) {
        reader.readAsArrayBuffer(file);
      } else {
        reader.readAsText(file);
      }
    });
  };

  // --- 1. SEQUÊNCIA (100% LOCAL / OFFLINE) ---
  const handleSequenceTranspose = () => {
    setIsLoading(true);
    setError('');
    setSequenceResult(null);

    const chords = sequenceText.trim().split(/\s+/).filter(c => c);
    if (chords.length === 0) {
      setError('Por favor, insira uma sequência de acordes.');
      setIsLoading(false);
      return;
    }

    try {
      const data = calcularSequenciaLocal(chords, action, interval);
      setSequenceResult(data);
    } catch (err) {
      console.error(err);
      setError('Não foi possível transpor a sequência.');
    } finally {
      setIsLoading(false);
    }
  };

  // --- 2. CIFRA COMPLETA E ARQUIVOS (.txt e .docx 100% LOCAL / OFFLINE) ---
  const handleCifraTranspose = async () => {
    setIsLoading(true);
    setError('');
    setTransposedCifra('');

    if (!cifraText && !selectedFile) {
      setError('O texto ou arquivo está vazio.');
      setIsLoading(false);
      return;
    }

    try {
      if (selectedFile && selectedFile.name.toLowerCase().endsWith('.docx')) {
        try {
          const blob = await transporArquivoDocxLocal(selectedFile, action, interval);
          const url = window.URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;

          const actionText = action === 'Aumentar' ? 'Acima' : 'Abaixo';
          const intervalText = interval.toString().replace('.', ',');
          const prefix = interval > 1
            ? `Transposto_${intervalText}_Tons_${actionText}_`
            : `Transposto_${intervalText}_Tom_${actionText}_`;

          a.download = `${prefix}${selectedFile.name}`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => window.URL.revokeObjectURL(url), 5000);

          setTransposedCifra('🎉 Arquivo DOCX transposto localmente e baixado com sucesso! Verifique a sua pasta de downloads.');
          return;
        } catch (docxErr) {
          // Fallback para extração de texto via mammoth caso o DOCX tenha XML incomum
          console.warn('Fallback mammoth para DOCX:', docxErr);
          const textoExtraido = await lerArquivoLocal(selectedFile);
          if (!textoExtraido || !textoExtraido.trim()) {
            throw new Error('Conteúdo vazio no arquivo DOCX.');
          }
          setTransposedCifra(processarCifraCompleta(textoExtraido, action, interval));
          return;
        }
      }

      let textToProcess = cifraText;
      if (selectedFile) {
        textToProcess = await lerArquivoLocal(selectedFile);
      }

      if (!textToProcess || !textToProcess.trim()) {
        throw new Error('Conteúdo vazio para transposição.');
      }

      const resultado = processarCifraCompleta(textToProcess, action, interval);
      setTransposedCifra(resultado);
    } catch (localErr) {
      console.error(localErr);
      setError('Erro ao processar a cifra localmente. Verifique o texto ou arquivo selecionado.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(transposedCifra);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2000);
  };

  const handleDownload = () => {
    const blob = new Blob([transposedCifra], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cifra_transposta.txt';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleClearCifra = () => {
    setCifraText('');
    setSelectedFile(null);
    setTransposedCifra('');
    setError('');
    if (document.getElementById('file-upload')) {
      document.getElementById('file-upload').value = null;
    }
  };

  // Drag and Drop Logic
  const handleDragEnter = (e) => {
    e.preventDefault(); e.stopPropagation(); dragCounter.current++;
    if (activeTab === 'cifra') setIsDragging(true);
  };
  const handleDragLeave = (e) => {
    e.preventDefault(); e.stopPropagation(); dragCounter.current--;
    if (dragCounter.current === 0) setIsDragging(false);
  };
  const handleDragOver = (e) => { e.preventDefault(); e.stopPropagation(); };
  const handleDrop = (e) => {
    e.preventDefault(); e.stopPropagation(); setIsDragging(false); dragCounter.current = 0;
    if (activeTab === 'cifra') {
      const file = e.dataTransfer.files[0];
      if (file && (file.name.endsWith('.txt') || file.name.endsWith('.docx'))) {
        setSelectedFile(file);
        setCifraText('');
      } else {
        setError('Por favor, solte apenas arquivos .txt ou .docx');
      }
    }
  };

  const actionOptions = [
    { label: 'Aumentar', value: 'Aumentar' },
    { label: 'Diminuir', value: 'Diminuir' }
  ];

  // --- LÓGICA DE BLOQUEIO E LOADING ---
  if (isAuthLoading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh', backgroundColor: '#282c34', color: '#61dafb', flexDirection: 'column' }}>
        <h2>⏳ Carregando sistema...</h2>
      </div>
    );
  }

  if (!user && !isVisitor) {
    return <Login onLogin={handleLoginAction} />;
  }

  return (
    <div className="AppLayout" onDragEnter={handleDragEnter} onDragLeave={handleDragLeave} onDragOver={handleDragOver} onDrop={handleDrop}>
      {isDragging && <DragDropOverlay />}

      {/* --- TOP BAR (Desktop e Mobile) --- */}
      <header className="top-bar glass-panel">
        <div className="logo-area">
          <Music className="logo-icon" size={24} />
          <span className="logo-text">LeviHub</span>
        </div>
        <div className="top-actions">
          {!isOnline ? (
            <span className="offline-status-pill" title="Modo Offline (Somente Leitura)">
              <WifiOff size={15} />
              <span className="hide-on-mobile">Offline (Leitura)</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => executarSincronizacaoOffline(user, isVisitor, true)}
              disabled={isSyncingOffline}
              className="sync-status-btn"
              title={
                lastSyncAt
                  ? `Espelho offline atualizado às ${new Date(lastSyncAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}. Clique para sincronizar agora.`
                  : 'Clique para baixar uma cópia local para uso offline'
              }
            >
              {isSyncingOffline ? (
                <RefreshCw size={15} className="spin-icon" />
              ) : (
                <CheckCircle2 size={15} />
              )}
              <span className="hide-on-mobile">
                {isSyncingOffline ? 'Sincronizando...' : 'Offline pronto'}
              </span>
            </button>
          )}
          {!isVisitor && (
            <button onClick={handleLogout} className="top-btn-logout">
              <LogOut size={18} /> <span className="hide-on-mobile">Sair</span>
            </button>
          )}
          {isVisitor && (
            <button onClick={() => setIsVisitor(false)} className="top-btn-login">
              <KeyRound size={18} /> <span className="hide-on-mobile">Entrar</span>
            </button>
          )}
        </div>
      </header>
      

      {/* --- NAVEGAÇÃO PRINCIPAL (Bottom Nav no Mobile / Sidebar no Desktop) --- */}
      <nav className="app-navigation glass-panel">
        <button
          className={`nav-item ${appMode === 'transpositor' ? 'active' : ''}`}
          onClick={() => { setAppMode('transpositor'); }}
        >
          <Music size={22} />
          <span>Transpositor</span>
        </button>
        
        {!isVisitor && (
          <button
            className={`nav-item ${appMode === 'escala' ? 'active' : ''}`}
            onClick={() => { setAppMode('escala'); }}
          >
            <Calendar size={22} />
            <span>Escalas</span>
          </button>
        )}

        {isVisitor && (
          <button
            className={`nav-item ${appMode === 'repertorio' ? 'active' : ''}`}
            onClick={() => { setAppMode('repertorio'); }}
          >
            <Bot size={22} />
            <span>Levi Roboto</span>
          </button>
        )}

        {!isVisitor && (
          <button
            className={`nav-item ${appMode === 'meu_repertorio' ? 'active' : ''}`}
            onClick={() => { setAppMode('meu_repertorio'); }}
          >
            <Guitar size={22} />
            <span>Repertório</span>
          </button>
        )}

        {!isVisitor && (
          <button
            className={`nav-item ${appMode === 'planejamento' ? 'active' : ''}`}
            onClick={() => { setAppMode('planejamento'); }}
          >
            <Calendar size={22} />
            <span>Planejamento</span>
          </button>
        )}

        {!isVisitor && (
          <button className={`nav-item ${appMode === 'repertorio' ? 'active' : ''}`} onClick={() => { setAppMode('repertorio'); }}>
            <Bot size={22} />
            <span>Levi Roboto</span>
          </button>
        )}
        
        {!isVisitor && (
          <button className={`nav-item ${appMode === 'membros' ? 'active' : ''}`} onClick={() => { setAppMode('membros'); }}>
            <Users size={22} />
            <span>Membros</span>
          </button>
        )}
        
        {!isVisitor && (
          <button className={`nav-item ${appMode === 'perfil' ? 'active' : ''}`} onClick={() => { setAppMode('perfil'); }}>
            <UserCircle size={22} />
            <span>Perfil</span>
          </button>
        )}
        
        {!isVisitor && user?.role === 'admin' && (
          <button className={`nav-item ${appMode === 'admin' ? 'active' : ''}`} onClick={() => { setAppMode('admin'); }}>
            <Settings size={22} />
            <span>Admin</span>
          </button>
        )}
      </nav>

      {/* --- ÁREA PRINCIPAL DE CONTEÚDO --- */}
      <main className="AppMain">

      {/* Banner de modo offline (somente leitura) */}
      {!isOnline && (
        <div className="offline-banner">
          📡 <b>Modo Offline (Somente Leitura)</b> — Transpositor, Escalas, Repertório, Cifras, Planejamento e Levi Roboto disponíveis localmente. Conecte-se à internet para salvar alterações.
        </div>
      )}

      {/* Toast quando uma tentativa de gravação é bloqueada sem internet */}
      {offlineToast && (
        <div className="offline-toast" role="status">
          {offlineToast}
        </div>
      )}

      {/* Banner de aviso para visitantes */}
      {isVisitor && (
        <div className="visitor-banner">
          ⚠️ Você está no modo <b>Visitante</b>. Faça login para acessar as escalas da sua igreja.
        </div>
      )}


      {/* --- LÓGICA DE ALTERNÂNCIA DE TELAS --- */}
      {appMode === 'transpositor' && (
        <>
          <h2 style={{ justifyContent: 'center', textAlign: 'center', color: 'var(--color-on-primary)', marginBottom: '24px', borderBottom: 'none' }}>
            <Music size={22} style={{ color: 'var(--color-primary)' }} />
            Transpositor Universal de Acordes
          </h2>

          <div className="controls">
            <h2>1. Escolha a Transposição</h2>
            <div className="controls-grid">
              <div className="action-control">
                <label>Ação</label>
                <ToggleSwitch options={actionOptions} selectedValue={action} onChange={setAction} />
              </div>
              <div className="interval-control">
                <label>Intervalo (em tons)</label>
                <NumberInput value={interval} onChange={setInterval} step={0.5} min={0.5} />
              </div>
            </div>
          </div>

          <div className="tabs">
            <button className={`tab-button ${activeTab === 'sequence' ? 'active' : ''}`} onClick={() => setActiveTab('sequence')}>
              Transpor Sequência
            </button>
            <button className={`tab-button ${activeTab === 'cifra' ? 'active' : ''}`} onClick={() => setActiveTab('cifra')}>
              Transpor Cifra Completa
            </button>
          </div>

          {activeTab === 'sequence' && (
            <div className="input-area">
              <h2>2. Insira a Sequência de Acordes</h2>
              <p className="tab-description">Use esta aba para transpor uma lista simples de acordes separados por espaço.</p>
              <input
                type="text"
                className="sequence-input"
                placeholder="Ex: G D/F# Em C"
                value={sequenceText}
                onChange={(e) => setSequenceText(e.target.value)}
              />
              <button className="main-button" style={{ marginTop: '15px' }} onClick={handleSequenceTranspose} disabled={isLoading}>
                {isLoading ? 'Processando...' : 'Transpor Sequência!'}
              </button>

              {sequenceResult && (
                <div className="result-area">
                  <h2>🎸 Resultado da Sequência</h2>
                  <div className="sequence-results-grid">
                    {sequenceResult.original_chords.map((original, index) => (
                      <div key={index} className="chord-card">
                        <div className="original">{original}</div>
                        <div className="transposed">{sequenceResult.transposed_chords[index]}</div>
                      </div>
                    ))}
                  </div>
                  <div className="copy-block">
                    Originais:   {sequenceResult.original_chords.join(' ')}<br />
                    Transpostos: {sequenceResult.transposed_chords.join(' ')}
                  </div>
                  {sequenceResult.explanations.length > 0 && (
                    <div style={{ marginTop: '15px' }}>
                      <h4>ℹ️ Informações Adicionais</h4>
                      {sequenceResult.explanations.map((exp, i) => <p key={i} className="explanation-text">{exp}</p>)}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTab === 'cifra' && (
            <>
              <div className="input-area">
                <h2>2. Insira a Cifra</h2>
                <p className="tab-description">Cole o texto abaixo OU arraste e solte um arquivo em qualquer lugar da tela.</p>
                <textarea
                  className="cifra-textarea"
                  placeholder="Ex:&#10;D G A&#10;Minha canção..."
                  value={cifraText}
                  onChange={(e) => {
                    setCifraText(e.target.value);
                    if (selectedFile) {
                      setSelectedFile(null);
                      if (document.getElementById('file-upload')) document.getElementById('file-upload').value = null;
                    }
                  }}
                />
                <div className="file-input-wrapper">
                  <label htmlFor="file-upload" className="file-input-label">
                    Ou Selecione um Arquivo (.txt, .docx)
                  </label>
                  <input id="file-upload" type="file" onChange={(e) => {
                    const file = e.target.files[0];
                    if (file) {
                      if (file.name.endsWith('.txt') || file.name.endsWith('.docx')) {
                        setSelectedFile(file);
                        setCifraText('');
                        setError('');
                      } else {
                        setError('Formato inválido. Use .txt ou .docx');
                      }
                    }
                  }} accept=".txt,.docx" />
                  {selectedFile &&
                    <p ref={fileStatusRef} className="file-selected-feedback">
                      Arquivo selecionado: {selectedFile.name}
                    </p>
                  }
                </div>
              </div>

              <button className="main-button" onClick={handleCifraTranspose} disabled={isLoading || (!cifraText && !selectedFile)}>
                {isLoading ? 'Processando...' : 'Transpor Cifra!'}
              </button>

              {transposedCifra && (
                <div className="result-area">
                  <h2>🎸 Cifra Transposta</h2>
                  <pre>{transposedCifra}</pre>
                  <div className="result-actions">
                    <button onClick={handleCopy}>{isCopied ? 'Copiado!' : 'Copiar'}</button>
                    <button onClick={handleDownload}>Baixar (.txt)</button>
                    <button onClick={handleClearCifra}>Limpar</button>
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}

      {/* --- LÓGICA DAS OUTRAS TELAS --- */}
      {!isVisitor && appMode === 'escala' && (
        <GeradorEscala />
      )}

      {!isVisitor && appMode === 'membros' && (
        <GestaoMembros />
      )}

      {appMode === 'repertorio' && (
        <LeviRoboto />
      )}

      {/* AS NOVAS TELAS ENTRAM AQUI */}
      {!isVisitor && appMode === 'meu_repertorio' && (
        <GerenciarRepertorio />
      )}

      {!isVisitor && appMode === 'planejamento' && (
        <Planejamento />
      )}

      {!isVisitor && appMode === 'perfil' && (
        <GerenciarPerfil />
      )}

      {!isVisitor && appMode === 'admin' && user?.role === 'admin' && (
        <AdminPanel />
      )}

      {error && <p style={{ color: '#ff4b4b', textAlign: 'center', marginTop: '15px' }}>{error}</p>}

      </main>
      
      <footer className="app-footer">
        <p>Desenvolvido para a Glória de Deus.<br />Copyright &copy; {new Date().getFullYear()} <a href="https://about.me/panfil" target="_blank" rel="noreferrer" style={{ color: 'inherit', textDecoration: 'underline' }}>Rafael Panfil</a></p>
      </footer>
    </div>
  );
}

export default App;