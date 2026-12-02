// componente: ConfiguracaoDatas.jsx
import React from 'react';
import { useScale } from '../../context/ScaleContext';
import { formatDataKey, formatDataDDMM } from '../../utils/escalaHelpers';

export default function ConfiguracaoDatas() {
  const {
    mes, setMes,
    ano, setAno,
    diaSemanaAlvo, setDiaSemanaAlvo,
    todasDatasMes,
    diasExcluidos,
    datasEscala,
    toggleDiaExcluido,
    mesesNomes,
    diasSemanaNomes,
  } = useScale();

  return (
    <div className="controls" style={{ marginBottom: '30px' }}>
      <h2>📅 Configuração do Mês</h2>
      <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap', marginTop: '15px' }}>

        <div style={{ flex: 1, minWidth: '150px' }}>
          <label>Mês:</label>
          <select
            value={mes}
            onChange={(e) => setMes(e.target.value)}
            style={{ width: '100%', padding: '10px', borderRadius: '5px', backgroundColor: '#282c34', color: 'white', border: '1px solid #4a505c' }}
          >
            {mesesNomes.map((nome, index) => (
              <option key={index} value={index}>{nome}</option>
            ))}
          </select>
        </div>

        <div style={{ flex: 1, minWidth: '150px' }}>
          <label>Ano:</label>
          <input
            type="number"
            value={ano}
            onChange={(e) => setAno(e.target.value)}
            style={{ width: '100%', padding: '10px', borderRadius: '5px', backgroundColor: '#282c34', color: 'white', border: '1px solid #4a505c' }}
          />
        </div>

        <div style={{ flex: 1, minWidth: '150px' }}>
          <label>Dia dos Cultos:</label>
          <select
            value={diaSemanaAlvo}
            onChange={(e) => setDiaSemanaAlvo(e.target.value)}
            style={{ width: '100%', padding: '10px', borderRadius: '5px', backgroundColor: '#282c34', color: 'white', border: '1px solid #4a505c' }}
          >
            {diasSemanaNomes.map((nome, index) => (
              <option key={index} value={index}>{nome}</option>
            ))}
          </select>
        </div>
      </div>

      <div style={{ marginTop: '20px', padding: '15px', backgroundColor: '#282c34', borderRadius: '8px', border: '1px dashed #61dafb', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '15px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
          <strong style={{ color: '#61dafb' }}>Dias da escala: </strong>
          {todasDatasMes.map((data) => {
            const key = formatDataKey(data);
            const label = formatDataDDMM(data);
            const isExcluido = diasExcluidos.includes(key);
            const isUltimoAtivo = !isExcluido && datasEscala.length <= 1;

            return (
              <span
                key={key}
                style={{
                  backgroundColor: isExcluido ? 'rgba(255, 75, 75, 0.12)' : '#4a505c',
                  border: isExcluido ? '1px dashed rgba(255, 107, 107, 0.5)' : '1px solid transparent',
                  color: isExcluido ? '#9ab' : 'white',
                  padding: '3px 10px',
                  borderRadius: '15px',
                  fontSize: '0.9em',
                  whiteSpace: 'nowrap',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  opacity: isExcluido ? 0.75 : 1,
                }}
              >
                <span style={{ textDecoration: isExcluido ? 'line-through' : 'none' }}>
                  {label}
                </span>
                <button
                  type="button"
                  onClick={() => toggleDiaExcluido(key)}
                  disabled={isUltimoAtivo}
                  aria-label={isExcluido ? `Reativar dia ${label} na escala` : `Remover dia ${label} da escala`}
                  title={
                    isExcluido
                      ? `Reativar ${label} na escala`
                      : isUltimoAtivo
                        ? 'A escala precisa ter pelo menos 1 dia ativo'
                        : `Remover ${label} da escala (sem culto)`
                  }
                  style={{
                    background: 'none',
                    border: 'none',
                    color: isExcluido ? '#2ecc71' : (isUltimoAtivo ? '#666' : '#ff6b6b'),
                    cursor: isUltimoAtivo ? 'not-allowed' : 'pointer',
                    fontWeight: 'bold',
                    fontSize: '1.05em',
                    lineHeight: 1,
                    padding: '0 2px',
                  }}
                >
                  {isExcluido ? '+' : '×'}
                </button>
              </span>
            );
          })}
        </div>
        <span style={{ fontSize: '0.8em', color: '#9ab', fontStyle: 'italic' }}>
          Clique em <strong style={{ color: '#ff6b6b' }}>×</strong> para remover um dia sem culto (ou <strong style={{ color: '#2ecc71' }}>+</strong> para reativar).
        </span>
      </div>
    </div>
  );
}
