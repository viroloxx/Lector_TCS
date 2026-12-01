import React from 'react';
import { useData } from '../../context/DataContext';
import { formatearMonedaVE } from '../../utils/formatters';
import { TabActiva } from './Sidebar';
import tcsLogo from '../../assets/images/tcs-logo.png';

interface HeaderProps {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onNavigate?: (tab: TabActiva) => void;
}

export const Header: React.FC<HeaderProps> = ({ sidebarOpen, onToggleSidebar, onNavigate }) => {
  const {
    tasaBCV,
    tasaEuroBCV,
    cargandoTasaBCV,
    fechaActualizacionBCV,
    fuenteTasaBCV,
    sincronizarTasaBCV,
    proyectos,
    cuotasCXC
  } = useData();

  // Contar únicamente proyectos cuya 1ra cuota o pago al contado aún está sin cobrar
  const proyectosPorCobrarCount = proyectos.filter((prj) =>
    cuotasCXC.some(
      (c) =>
        c.proyectoId === prj.id &&
        c.estatus !== 'Cobrado' &&
        (c.numeroCuota === 1 || c.totalCuotas === 1 || prj.modalidadPago === 'Al Contado')
    )
  ).length;
  const hayCobrosPendientes = proyectosPorCobrarCount > 0;

  const handleSyncBCV = async (e: React.MouseEvent) => {
    e.stopPropagation();
    await sincronizarTasaBCV();
  };

  return (
    <header
      style={{
        minHeight: '76px',
        backgroundColor: '#ffffff',
        borderBottom: '1px solid #e2e8f0',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '16px',
        padding: '10px 26px',
        position: 'sticky',
        top: 0,
        zIndex: 50,
        boxShadow: '0 2px 6px rgba(15, 23, 42, 0.04)'
      }}
    >
      {/* Botón colapsar menú y Nombre del Portal */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexShrink: 0 }}>
        <button
          onClick={onToggleSidebar}
          title={sidebarOpen ? 'Colapsar menú lateral' : 'Expandir menú lateral'}
          style={{
            background: '#f8fafc',
            border: '1.5px solid #cbd5e1',
            borderRadius: '10px',
            padding: '8px 12px',
            cursor: 'pointer',
            fontSize: '1.15rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#0f172a'
          }}
        >
          {sidebarOpen ? '◀' : '☰'}
        </button>

        {/* Logo TCS e Identidad del Portal alineados */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div
            style={{
              backgroundColor: '#0f172a',
              borderRadius: '10px',
              padding: '6px 12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 2px 5px rgba(15, 23, 42, 0.12)'
            }}
          >
            <img
              src={tcsLogo}
              alt="Logo TCS"
              style={{
                height: '30px',
                width: 'auto',
                display: 'block'
              }}
            />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
            <span
              style={{
                fontSize: '0.92rem',
                fontWeight: 800,
                color: '#0f172a',
                letterSpacing: '0.04em',
                lineHeight: 1.15,
                textTransform: 'uppercase'
              }}
            >
              Technology Consulting Solutions
            </span>
            <span
              style={{
                fontSize: '0.82rem',
                fontWeight: 600,
                color: '#64748b',
                lineHeight: 1.3
              }}
            >
              Portal de Gestión de Cobros y Pagos
            </span>
          </div>
        </div>
      </div>

      {/* Botón de estado de cobros: Azul vibrante con pulso mientras haya cobros; Verde TCS bloqueado solo cuando no hay ninguno */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          flex: 1,
          padding: '0 14px'
        }}
      >
        <button
          type="button"
          disabled={!hayCobrosPendientes}
          onClick={() => {
            if (hayCobrosPendientes) {
              onNavigate?.('cxc');
            }
          }}
          className={hayCobrosPendientes ? 'pulse-glow-candado' : undefined}
          title={
            hayCobrosPendientes
              ? 'Cobros Nuevos pendientes: Haz clic para ir directamente al Control de Cuentas por Cobrar (CXC)'
              : 'Todos los proyectos están al día: Ningún proyecto por cobrar'
          }
          style={{
            background: hayCobrosPendientes
              ? 'linear-gradient(135deg, #1d4ed8 0%, #2563eb 55%, #0284c7 100%)'
              : 'linear-gradient(135deg, #00b876 0%, #00cc84 100%)',
            border: hayCobrosPendientes ? '2px solid #60a5fa' : '2px solid #34d399',
            borderRadius: '12px',
            padding: '10px 22px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            cursor: hayCobrosPendientes ? 'pointer' : 'not-allowed',
            userSelect: 'none',
            transition: 'background 0.25s ease, border-color 0.25s ease, filter 0.15s ease',
            color: '#ffffff',
            boxShadow: hayCobrosPendientes ? undefined : '0 2px 8px rgba(0, 184, 118, 0.28)'
          }}
        >
          {hayCobrosPendientes ? (
            <>
              <span
                style={{
                  width: '11px',
                  height: '11px',
                  borderRadius: '50%',
                  backgroundColor: '#ffffff',
                  boxShadow: '0 0 8px rgba(255, 255, 255, 0.9)',
                  flexShrink: 0
                }}
              />
              <div style={{ fontSize: '0.96rem', color: '#ffffff', whiteSpace: 'nowrap', letterSpacing: '0.01em' }}>
                <strong style={{ fontWeight: 800 }}>Cobros Nuevos:</strong>{' '}
                <span style={{ fontWeight: 600 }}>
                  {proyectosPorCobrarCount}{' '}
                  {proyectosPorCobrarCount === 1 ? 'proyecto por cobrar' : 'proyectos por cobrar'}
                </span>
              </div>
              <span
                style={{
                  fontSize: '1.05rem',
                  fontWeight: 800,
                  color: '#e0f2fe',
                  lineHeight: 1,
                  marginLeft: '2px'
                }}
              >
                →
              </span>
            </>
          ) : (
            <>
              <span
                style={{
                  fontSize: '1.05rem',
                  fontWeight: 800,
                  color: '#ffffff',
                  lineHeight: 1,
                  flexShrink: 0
                }}
              >
                ✓
              </span>
              <div style={{ fontSize: '0.96rem', color: '#ffffff', whiteSpace: 'nowrap', letterSpacing: '0.01em', fontWeight: 800 }}>
                Ningún proyecto por cobrar
              </div>
            </>
          )}
        </button>
      </div>

      {/* Acciones del Header: Indicador de Tasa Oficial BCV conectado en vivo (solo lectura + sincronización oficial) */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexShrink: 0 }}>
        {/* Indicador de Tasa BCV */}
        <div
          title={
            fechaActualizacionBCV
              ? `Tasa Oficial del Banco Central de Venezuela (Actualizado: ${fechaActualizacionBCV})`
              : 'Tasa Oficial del Banco Central de Venezuela (BCV)'
          }
          style={{
            backgroundColor: '#f8fafc',
            border: `1.5px solid ${fuenteTasaBCV === 'BCV Oficial (En Vivo)' ? '#a7f3d0' : '#cbd5e1'}`,
            borderRadius: '12px',
            padding: '8px 14px',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            userSelect: 'none',
            transition: 'all 0.2s ease'
          }}
        >
          <span
            style={{
              fontSize: '0.76rem',
              fontWeight: 800,
              color: fuenteTasaBCV === 'BCV Oficial (En Vivo)' ? '#065f46' : '#0f172a',
              backgroundColor: fuenteTasaBCV === 'BCV Oficial (En Vivo)' ? '#d1fae5' : '#e2e8f0',
              padding: '5px 8px',
              borderRadius: '7px',
              letterSpacing: '0.04em'
            }}
          >
            BCV
          </span>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>
                {cargandoTasaBCV ? 'Sincronizando BCV...' : 'Tasa Oficial BCV'}
              </span>
              {fuenteTasaBCV === 'BCV Oficial (En Vivo)' && !cargandoTasaBCV && (
                <span
                  title="Sincronizada en vivo con el BCV"
                  style={{
                    width: '8px',
                    height: '8px',
                    borderRadius: '50%',
                    backgroundColor: '#059669',
                    display: 'inline-block'
                  }}
                />
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '2px' }}>
              <span
                style={{
                  fontFamily: "'JetBrains Mono', monospace",
                  fontWeight: 700,
                  fontSize: '0.94rem',
                  color: '#0f172a',
                  whiteSpace: 'nowrap'
                }}
              >
                {formatearMonedaVE(tasaBCV, 'VES')} / $
              </span>
              <span style={{ color: '#cbd5e1', fontWeight: 700 }}>|</span>
              <span
                title="Tasa Oficial del Euro BCV (solo informativo en la barra superior)"
                style={{
                  fontFamily: "'JetBrains Mono', monospace",
                  fontWeight: 700,
                  fontSize: '0.94rem',
                  color: '#0369a1',
                  whiteSpace: 'nowrap'
                }}
              >
                {tasaEuroBCV !== null ? `${formatearMonedaVE(tasaEuroBCV, 'VES')} / €` : '— / €'}
              </span>
            </div>
          </div>

          {/* Botón para sincronizar en vivo con el BCV */}
          <button
            type="button"
            onClick={handleSyncBCV}
            disabled={cargandoTasaBCV}
            title="Consultar y actualizar ahora mismo el valor oficial del dólar BCV en vivo"
            style={{
              backgroundColor: '#ffffff',
              border: '1px solid #cbd5e1',
              borderRadius: '8px',
              width: '32px',
              height: '32px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: cargandoTasaBCV ? 'wait' : 'pointer',
              color: '#0284c7',
              fontWeight: 800,
              fontSize: '1.05rem',
              padding: 0,
              transition: 'all 0.15s ease'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = '#f0f9ff';
              e.currentTarget.style.borderColor = '#0284c7';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = '#ffffff';
              e.currentTarget.style.borderColor = '#cbd5e1';
            }}
          >
            ↻
          </button>
        </div>
      </div>
    </header>
  );
};
