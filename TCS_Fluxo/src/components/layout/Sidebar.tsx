import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';

export type TabActiva = 'dashboard' | 'proyeccion' | 'cxc' | 'cxp' | 'flujo_caja' | 'pmo';

interface SidebarProps {
  collapsed: boolean;
  onToggle: () => void;
  activeTab: TabActiva;
  onSelectTab: (tab: TabActiva) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  collapsed,
  activeTab,
  onSelectTab
}) => {
  const { usuario, logout } = useAuth();
  const { tasaBCV, tasaEuroBCV, cargandoTasaBCV, sincronizarTasaBCV, fechaActualizacionBCV } = useData();
  const [confirmarSalidaOpen, setConfirmarSalidaOpen] = useState<boolean>(false);
  const [perfilUsuarioOpen, setPerfilUsuarioOpen] = useState<boolean>(false);
  const menuItems = [
    {
      id: 'dashboard' as TabActiva,
      label: 'Tablero de Control',
      symbol: '▣',
      desc: 'KPIs y Resumen Financiero'
    },
    {
      id: 'cxc' as TabActiva,
      label: 'Control de Cobros',
      symbol: '↙',
      desc: 'Facturación y Recaudación'
    },
    {
      id: 'cxp' as TabActiva,
      label: 'Compromisos de Pago',
      symbol: '↗',
      desc: 'Candado Financiero a Terceros'
    },
    {
      id: 'flujo_caja' as TabActiva,
      label: 'Flujo de Caja',
      symbol: '◈',
      desc: 'Caja y Capital de Proyectos'
    }
  ];

  return (
    <>
      <aside
        style={{
          width: collapsed ? '72px' : '260px',
          backgroundColor: '#0f172a', // Navy institucional TCS
          color: '#ffffff',
          transition: 'width 0.25s ease-in-out',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          flexShrink: 0,
          height: 'calc(100vh - 76px)',
          position: 'sticky',
          top: '76px',
          borderRight: '1px solid #1e293b',
          userSelect: 'none',
          overflowX: 'hidden'
        }}
      >
        {/* Navegación Principal */}
        <div style={{ padding: collapsed ? '16px 8px' : '20px 16px' }}>
          {!collapsed && (
            <div style={{ marginBottom: '20px', paddingLeft: '8px' }}>
              <span
                style={{
                  fontSize: '0.75rem',
                  textTransform: 'uppercase',
                  color: '#94a3b8',
                  fontWeight: 700,
                  letterSpacing: '0.05em'
                }}
              >
                Módulos
              </span>
            </div>
          )}

          <nav style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {menuItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => onSelectTab(item.id)}
                  title={collapsed ? item.label : undefined}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    width: '100%',
                    padding: collapsed ? '12px 0' : '12px 14px',
                    justifyContent: collapsed ? 'center' : 'flex-start',
                    backgroundColor: isActive ? '#1e293b' : 'transparent',
                    color: isActive ? '#ffffff' : '#cbd5e1',
                    border: 'none',
                    borderRadius: '10px',
                    cursor: 'pointer',
                    textAlign: 'left',
                    borderLeft: isActive ? '4px solid #38bdf8' : '4px solid transparent',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <span
                    style={{
                      fontSize: '1.15rem',
                      fontWeight: 700,
                      lineHeight: 1,
                      width: '24px',
                      textAlign: 'center',
                      color: isActive ? '#38bdf8' : '#94a3b8'
                    }}
                  >
                    {item.symbol}
                  </span>
                  {!collapsed && (
                    <div style={{ display: 'flex', flexDirection: 'column' }}>
                      <span style={{ fontSize: '0.92rem', fontWeight: isActive ? 700 : 500 }}>
                        {item.label}
                      </span>
                      <span style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                        {item.desc}
                      </span>
                    </div>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Footer del Sidebar: Perfil de Usuario, Botón Salir y Versión */}
        <div
          style={{
            padding: collapsed ? '14px 8px' : '16px',
            borderTop: '1px solid #1e293b',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px'
          }}
        >
          {/* Bloque de Usuario */}
          <button
            type="button"
            onClick={() => setPerfilUsuarioOpen(true)}
            title={
              collapsed
                ? `Ver perfil: ${usuario?.nombre || 'Administrador GECOP'} (${usuario?.rol || 'Finanzas & Cobros'})`
                : 'Haz clic para ver tu perfil, permisos y estado de sesión'
            }
            style={{
              width: '100%',
              backgroundColor: 'rgba(30, 41, 59, 0.55)',
              border: '1px solid #334155',
              borderRadius: '10px',
              padding: collapsed ? '6px 0' : '8px 10px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: collapsed ? 'center' : 'space-between',
              gap: '10px',
              cursor: 'pointer',
              textAlign: 'left',
              transition: 'background-color 0.15s ease, border-color 0.15s ease'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = '#1e293b';
              e.currentTarget.style.borderColor = '#38bdf8';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = 'rgba(30, 41, 59, 0.55)';
              e.currentTarget.style.borderColor = '#334155';
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', overflow: 'hidden' }}>
              <div
                style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '50%',
                  backgroundColor: '#0f172a',
                  border: '1.5px solid #38bdf8',
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 700,
                  fontSize: '0.85rem',
                  flexShrink: 0
                }}
              >
                {usuario?.iniciales || 'AD'}
              </div>

              {!collapsed && (
                <div style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                  <span
                    style={{
                      fontSize: '0.86rem',
                      fontWeight: 700,
                      color: '#f8fafc',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis'
                    }}
                  >
                    {usuario?.nombre || 'Administrador GECOP'}
                  </span>
                  <span
                    style={{
                      fontSize: '0.74rem',
                      color: '#94a3b8',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis'
                    }}
                  >
                    {usuario?.rol || 'Finanzas & Cobros'}
                  </span>
                </div>
              )}
            </div>

            {!collapsed && (
              <span style={{ color: '#38bdf8', fontSize: '0.90rem', fontWeight: 700, flexShrink: 0 }}>
                ▸
              </span>
            )}
          </button>

          {/* Botón Salir */}
          <button
            onClick={() => setConfirmarSalidaOpen(true)}
            title="Cerrar sesión del sistema"
            style={{
              backgroundColor: '#dc2626',
              border: '1px solid #ef4444',
              cursor: 'pointer',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              fontSize: '0.88rem',
              fontWeight: 700,
              padding: collapsed ? '8px 0' : '9px 12px',
              borderRadius: '8px',
              width: '100%',
              transition: 'background-color 0.15s ease'
            }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#b91c1c')}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '#dc2626')}
          >
            <span style={{ fontSize: '1rem', fontWeight: 700, lineHeight: 1 }}>↪</span>
            {!collapsed && <span>Salir</span>}
          </button>

          {/* Versión corporativa */}
          <div style={{ textAlign: collapsed ? 'center' : 'left', paddingTop: '4px' }}>
            {!collapsed ? (
              <div>
                <div style={{ fontSize: '0.76rem', fontWeight: 600, color: '#94a3b8' }}>
                  TCS ERP • Módulo ADM
                </div>
                <div style={{ fontSize: '0.70rem', color: '#64748b', marginTop: '2px' }}>
                  v1.0.0 • Ecosistema GECOP
                </div>
              </div>
            ) : (
              <span style={{ fontSize: '0.72rem', color: '#64748b' }}>v1.0</span>
            )}
          </div>
        </div>
      </aside>

      {perfilUsuarioOpen &&
        createPortal(
          <div
            onClick={() => setPerfilUsuarioOpen(false)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-perfil-titulo"
            style={{
              position: 'fixed',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              backgroundColor: 'rgba(15, 23, 42, 0.65)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 1000,
              padding: '20px'
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                backgroundColor: '#ffffff',
                borderRadius: '16px',
                padding: '28px 32px',
                maxWidth: '580px',
                width: '94%',
                maxHeight: '90vh',
                overflowY: 'auto',
                boxShadow: '0 20px 30px -5px rgba(0, 0, 0, 0.25)',
                border: '1px solid #cbd5e1',
                fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
              }}
            >
              {/* Cabecera del perfil */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                  <div
                    style={{
                      width: '50px',
                      height: '50px',
                      borderRadius: '50%',
                      backgroundColor: '#0f172a',
                      border: '2px solid #38bdf8',
                      color: '#ffffff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 800,
                      fontSize: '1.1rem',
                      flexShrink: 0
                    }}
                  >
                    {usuario?.iniciales || 'AD'}
                  </div>
                  <div>
                    <h3 id="modal-perfil-titulo" style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800, color: '#0f172a' }}>
                      {usuario?.nombre || 'Administrador GECOP'}
                    </h3>
                    <div style={{ fontSize: '0.86rem', color: '#0284c7', fontWeight: 700, marginTop: '2px' }}>
                      {usuario?.rol || 'Finanzas & Cobros'}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setPerfilUsuarioOpen(false)}
                  title="Cerrar perfil"
                  style={{
                    background: '#f1f5f9',
                    border: '1px solid #cbd5e1',
                    borderRadius: '8px',
                    width: '34px',
                    height: '34px',
                    fontSize: '1.1rem',
                    cursor: 'pointer',
                    color: '#475569',
                    fontWeight: 700
                  }}
                >
                  ✕
                </button>
              </div>

              {/* Datos corporativos de solo lectura */}
              <div
                style={{
                  backgroundColor: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: '12px',
                  padding: '14px 16px',
                  marginBottom: '16px',
                  fontSize: '0.88rem'
                }}
              >
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div>
                    <span style={{ display: 'block', fontSize: '0.76rem', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>
                      Correo Corporativo
                    </span>
                    <strong style={{ color: '#0f172a' }}>{usuario?.correo || 'admin@tcs.com.ve'}</strong>
                  </div>
                  <div>
                    <span style={{ display: 'block', fontSize: '0.76rem', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>
                      Estado de Cuenta
                    </span>
                    <strong style={{ color: '#059669' }}>● Activa y Verificada</strong>
                  </div>
                </div>
                <div
                  style={{
                    marginTop: '10px',
                    paddingTop: '8px',
                    borderTop: '1px dashed #cbd5e1',
                    fontSize: '0.78rem',
                    color: '#64748b'
                  }}
                >
                  Cuenta administrada de forma centralizada por TI / Odoo. Para cambios de correo, contraseña o rol, solicítelo al área de Administración TI.
                </div>
              </div>

              {/* Permisos habilitados */}
              <div
                style={{
                  backgroundColor: '#ffffff',
                  border: '1px solid #e2e8f0',
                  borderRadius: '12px',
                  padding: '14px 16px',
                  marginBottom: '16px'
                }}
              >
                <div style={{ fontSize: '0.80rem', fontWeight: 800, color: '#1e293b', textTransform: 'uppercase', marginBottom: '10px' }}>
                  Permisos Asignados en GECOP
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.86rem', color: '#334155', fontWeight: 600 }}>
                  <div><span style={{ color: '#059669', fontWeight: 800 }}>✓</span> Consulta de Tablero de Control, KPIs y Proyecciones</div>
                  <div><span style={{ color: '#059669', fontWeight: 800 }}>✓</span> Registro de Cobros (1ra Cuota y Pago al Contado)</div>
                  <div><span style={{ color: '#059669', fontWeight: 800 }}>✓</span> Autorización de Pagos a Terceros con Candado Financiero</div>
                  <div><span style={{ color: '#059669', fontWeight: 800 }}>✓</span> Proyección de Flujo de Caja de Proyectos (1 a 12 meses)</div>
                  <div><span style={{ color: '#059669', fontWeight: 800 }}>✓</span> Exportación de Resúmenes en PDF e Impresión</div>
                </div>
              </div>

              {/* Estado de sincronización BCV y acciones rápidas */}
              <div
                style={{
                  backgroundColor: '#f0f9ff',
                  border: '1px solid #bae6fd',
                  borderRadius: '12px',
                  padding: '12px 16px',
                  marginBottom: '20px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '10px'
                }}
              >
                <div style={{ fontSize: '0.84rem', color: '#0c4a6e' }}>
                  <div style={{ fontWeight: 800 }}>Tasas Oficiales BCV Activas</div>
                  <div style={{ fontFamily: "'JetBrains Mono', monospace", fontWeight: 700, marginTop: '2px' }}>
                    Bs. {tasaBCV.toFixed(2)} / $ {tasaEuroBCV ? `• Bs. ${tasaEuroBCV.toFixed(2)} / €` : ''}
                  </div>
                  {fechaActualizacionBCV && (
                    <div style={{ fontSize: '0.74rem', color: '#0369a1', marginTop: '2px' }}>
                      Última consulta: {fechaActualizacionBCV}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => sincronizarTasaBCV()}
                  disabled={cargandoTasaBCV}
                  style={{
                    padding: '7px 12px',
                    borderRadius: '8px',
                    border: '1.5px solid #0284c7',
                    backgroundColor: '#ffffff',
                    color: '#0369a1',
                    fontWeight: 700,
                    fontSize: '0.82rem',
                    cursor: cargandoTasaBCV ? 'wait' : 'pointer'
                  }}
                >
                  {cargandoTasaBCV ? 'Actualizando...' : '↻ Actualizar BCV'}
                </button>
              </div>

              {/* Pie del modal */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => {
                    setPerfilUsuarioOpen(false);
                    setConfirmarSalidaOpen(true);
                  }}
                  style={{
                    padding: '9px 16px',
                    fontSize: '0.88rem',
                    fontWeight: 700,
                    borderRadius: '10px',
                    backgroundColor: '#fef2f2',
                    color: '#dc2626',
                    border: '1.5px solid #fca5a5',
                    cursor: 'pointer'
                  }}
                >
                  ↪ Cerrar Sesión
                </button>
                <button
                  type="button"
                  onClick={() => setPerfilUsuarioOpen(false)}
                  style={{
                    padding: '9px 20px',
                    fontSize: '0.90rem',
                    fontWeight: 700,
                    borderRadius: '10px',
                    backgroundColor: '#0f172a',
                    color: '#ffffff',
                    border: 'none',
                    cursor: 'pointer'
                  }}
                >
                  Entendido
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {confirmarSalidaOpen &&
        createPortal(
          <div
            onClick={() => setConfirmarSalidaOpen(false)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-salir-titulo"
            style={{
              position: 'fixed',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              backgroundColor: 'rgba(15, 23, 42, 0.65)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 200,
              padding: '20px'
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                backgroundColor: '#ffffff',
                borderRadius: '16px',
                padding: '30px 32px',
                maxWidth: '520px',
                width: '94%',
                boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.25)',
                border: '1px solid #cbd5e1',
                fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  marginBottom: '14px'
                }}
              >
                <span
                  style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '10px',
                    backgroundColor: '#fef2f2',
                    border: '1px solid #fecaca',
                    color: '#dc2626',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '1.2rem',
                    fontWeight: 800,
                    flexShrink: 0
                  }}
                >
                  ↪
                </span>
                <h3
                  id="modal-salir-titulo"
                  style={{
                    margin: 0,
                    fontSize: '1.2rem',
                    fontWeight: 800,
                    color: '#0f172a'
                  }}
                >
                  Confirmar Cierre de Sesión
                </h3>
              </div>

              <p
                style={{
                  margin: '0 0 24px 0',
                  fontSize: '0.96rem',
                  lineHeight: 1.5,
                  color: '#334155'
                }}
              >
                ¿Está seguro que desea cerrar la sesión actual de{' '}
                <strong style={{ color: '#0f172a' }}>
                  {usuario?.nombre || 'Administrador GECOP'}
                </strong>{' '}
                y volver a la pantalla de inicio de sesión?
              </p>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  gap: '12px'
                }}
              >
                <button
                  type="button"
                  onClick={() => setConfirmarSalidaOpen(false)}
                  style={{
                    padding: '10px 18px',
                    fontSize: '0.92rem',
                    fontWeight: 600,
                    borderRadius: '10px',
                    backgroundColor: '#ffffff',
                    color: '#0f172a',
                    border: '2px solid #cbd5e1',
                    cursor: 'pointer'
                  }}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmarSalidaOpen(false);
                    logout();
                  }}
                  style={{
                    padding: '10px 20px',
                    fontSize: '0.92rem',
                    fontWeight: 700,
                    borderRadius: '10px',
                    backgroundColor: '#dc2626',
                    color: '#ffffff',
                    border: '1px solid #b91c1c',
                    cursor: 'pointer'
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#b91c1c')}
                  onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '#dc2626')}
                >
                  Sí, Salir a la pantalla principal
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
