import React, { useState, useEffect, useMemo } from 'react';
import { useData } from '../../context/DataContext';
import { Button } from './Button';
import { formatearMonedaVE } from '../../utils/formatters';
import { BANCOS_VENEZOLANOS } from '../../data/mockData';

export interface OpcionPagoCXP {
  id: string;
  nombre: string;
  porcentaje: number;
  montoUSD: number;
}

export const OPCIONES_PAGO_CXP: OpcionPagoCXP[] = [
  { id: 'preventa', nombre: 'Preventa', porcentaje: 5, montoUSD: 3200 },
  { id: 'ventas', nombre: 'Ventas', porcentaje: 10, montoUSD: 6400 },
  { id: 'alianzas', nombre: 'Alianzas Estratégicas', porcentaje: 7, montoUSD: 4480 },
  { id: 'directores', nombre: 'Directores', porcentaje: 15, montoUSD: 9600 }
];

interface ModalNuevoPagoProps {
  isOpen: boolean;
  onClose: () => void;
  compromisoInicialId?: string;
  onPagoExitoso?: (proveedor: string, concepto: string) => void;
}

export const ModalNuevoPago: React.FC<ModalNuevoPagoProps> = ({
  isOpen,
  onClose,
  compromisoInicialId,
  onPagoExitoso
}) => {
  const { compromisosCXP, tasaBCV, tasaEuroBCV, marcarCompromisoPagado } = useData();
  const [compromisoSeleccionadoId, setCompromisoSeleccionadoId] = useState<string>('');
  const [opcionSeleccionadaId, setOpcionSeleccionadaId] = useState<string>('preventa');

  // Obtener fecha actual en formato local YYYY-MM-DD
  const getFechaHoy = (): string => {
    const hoy = new Date();
    const year = hoy.getFullYear();
    const month = String(hoy.getMonth() + 1).padStart(2, '0');
    const day = String(hoy.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const fechaHoy = getFechaHoy();
  const [fechaPago, setFechaPago] = useState<string>(fechaHoy);
  const [tasaPagoInput, setTasaPagoInput] = useState<string>(tasaBCV.toFixed(2));
  const [monedaTasaPago, setMonedaTasaPago] = useState<'USD' | 'EUR'>('USD');
  const [bancoOrigen, setBancoOrigen] = useState<string>(BANCOS_VENEZOLANOS[0].etiquetaCta);
  const [referencia, setReferencia] = useState<string>('');

  // Sincronizar compromiso y opción al abrir el modal
  useEffect(() => {
    if (isOpen) {
      if (compromisoInicialId) {
        setCompromisoSeleccionadoId(compromisoInicialId);
      } else {
        const primeroLiberado = compromisosCXP.find((c) => c.estatus === 'Por Pagar');
        setCompromisoSeleccionadoId(primeroLiberado ? primeroLiberado.id : '');
      }
      setOpcionSeleccionadaId('preventa');
      setFechaPago(fechaHoy);
      setTasaPagoInput(tasaBCV.toFixed(2));
      setMonedaTasaPago('USD');
      setReferencia('');
    }
  }, [isOpen, compromisoInicialId, compromisosCXP, fechaHoy, tasaBCV]);

  const tasaAplicadaNumerica = useMemo(() => {
    const parsed = parseFloat(tasaPagoInput.replace(',', '.'));
    if (isNaN(parsed) || parsed <= 0) return 0;
    return Number(parsed.toFixed(2));
  }, [tasaPagoInput]);

  const tasaEfectivaModal = tasaAplicadaNumerica > 0 ? tasaAplicadaNumerica : tasaBCV;
  const simboloDivisaTasa = monedaTasaPago === 'EUR' ? '€' : '$';

  if (!isOpen) return null;

  // Filtrar solo los compromisos que el Candado Financiero ha liberado ('Por Pagar')
  const compromisosLiberados = compromisosCXP.filter(
    (c) => c.estatus === 'Por Pagar' || c.id === compromisoSeleccionadoId
  );
  const opcionSeleccionada =
    OPCIONES_PAGO_CXP.find((opc) => opc.id === opcionSeleccionadaId) || OPCIONES_PAGO_CXP[0];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!opcionSeleccionada) {
      alert('Por favor seleccione una opción de pago');
      return;
    }
    if (!fechaPago) {
      alert('Por favor seleccione la fecha en que se realizó el pago');
      return;
    }
    if (fechaPago > fechaHoy) {
      alert('La fecha seleccionada no puede ser posterior a la fecha actual');
      return;
    }
    if (tasaAplicadaNumerica <= 0) {
      alert('Por favor ingrese una tasa de cambio válida en Bolívares (mayor a 0,00, máx. 2 decimales).');
      return;
    }
    const idParaMarcar = compromisoSeleccionadoId || compromisosLiberados[0]?.id;
    if (idParaMarcar) {
      marcarCompromisoPagado(
        idParaMarcar,
        referencia,
        fechaPago,
        tasaAplicadaNumerica,
        monedaTasaPago
      );
    }
    if (onPagoExitoso) {
      onPagoExitoso(opcionSeleccionada.nombre, `${opcionSeleccionada.porcentaje}%`);
    }
    onClose();
  };

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.6)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 100,
        padding: '20px'
      }}
    >
      <div
        style={{
          backgroundColor: '#ffffff',
          borderRadius: '16px',
          padding: '30px 34px',
          maxWidth: '760px',
          width: '94%',
          maxHeight: '92vh',
          overflowY: 'auto',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2)',
          border: '1px solid #cbd5e1'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
          <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 700, color: '#0f172a' }}>
            Autorizar Pago a Proveedor
          </h3>
          <button
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              fontSize: '1.5rem',
              cursor: 'pointer',
              color: '#64748b'
            }}
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          {/* Selector de lista de opciones CXP */}
          <div style={{ marginBottom: '18px' }}>
            <label style={{ display: 'block', fontWeight: 700, fontSize: '0.90rem', color: '#1e293b', marginBottom: '6px' }}>
              1. Seleccione Compromiso Habilitado por Candado Financiero:
            </label>
            {compromisosLiberados.length === 0 && !compromisoInicialId ? (
              <div
                style={{
                  padding: '14px',
                  backgroundColor: '#fef2f2',
                  border: '1px solid #fecaca',
                  borderRadius: '10px',
                  color: '#991b1b',
                  fontSize: '0.90rem'
                }}
              >
                No hay compromisos en estatus <strong>"Por Pagar"</strong> disponibles. Los compromisos existentes están retenidos por el candado financiero hasta que los clientes abonen sus respectivas cuotas.
              </div>
            ) : (
              <select
                value={opcionSeleccionadaId}
                onChange={(e) => setOpcionSeleccionadaId(e.target.value)}
                required
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  borderRadius: '10px',
                  border: '1.5px solid #cbd5e1',
                  fontSize: '0.92rem',
                  backgroundColor: '#f8fafc',
                  color: '#0f172a',
                  fontWeight: 600
                }}
              >
                {OPCIONES_PAGO_CXP.map((opc) => (
                  <option key={opc.id} value={opc.id}>
                    {opc.nombre} | {opc.porcentaje}% | ${opc.montoUSD.toLocaleString('es-VE')}
                  </option>
                ))}
              </select>
            )}
          </div>

          {opcionSeleccionada && (
            <div
              style={{
                backgroundColor: '#fffbeb',
                border: '1px solid #fde68a',
                borderRadius: '10px',
                padding: '14px',
                marginBottom: '18px'
              }}
            >
              <div style={{ fontSize: '0.85rem', color: '#92400e', fontWeight: 600 }}>
                Compromiso Validado ({opcionSeleccionada.porcentaje}% a pagar):
              </div>
              <div
                style={{
                  fontFamily: "'JetBrains Mono', monospace",
                  fontWeight: 700,
                  fontSize: '1.2rem',
                  color: '#b45309',
                  marginTop: '4px'
                }}
              >
                {formatearMonedaVE(opcionSeleccionada.montoUSD * tasaEfectivaModal, 'VES')} (Tasa {formatearMonedaVE(tasaEfectivaModal, 'VES')} / {simboloDivisaTasa})
              </div>
              <div
                style={{
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: '0.88rem',
                  color: '#475569',
                  marginTop: '2px',
                  fontWeight: 600
                }}
              >
                Referencia en Dólares: {formatearMonedaVE(opcionSeleccionada.montoUSD, 'USD')} USD
              </div>
            </div>
          )}

          {/* 2. Fecha del Pago */}
          <div style={{ marginBottom: '18px' }}>
            <label style={{ display: 'block', fontWeight: 700, fontSize: '0.90rem', color: '#1e293b', marginBottom: '6px' }}>
              2. Fecha en que se realizó el pago:
            </label>
            <input
              type="date"
              value={fechaPago}
              max={fechaHoy}
              onChange={(e) => setFechaPago(e.target.value)}
              onClick={(e) => {
                try {
                  if ('showPicker' in e.currentTarget) {
                    e.currentTarget.showPicker();
                  }
                } catch {
                  // Fallback si no está disponible
                }
              }}
              onKeyDown={(e) => {
                // Campo no editable mediante teclado; solo seleccionable con el calendario
                if (e.key !== 'Tab') {
                  e.preventDefault();
                }
              }}
              title="Haga clic para seleccionar la fecha en el calendario"
              required
              style={{
                width: '100%',
                padding: '10px 14px',
                borderRadius: '10px',
                border: '1.5px solid #cbd5e1',
                fontSize: '0.90rem',
                backgroundColor: '#ffffff',
                color: '#0f172a',
                fontWeight: 600,
                boxSizing: 'border-box',
                cursor: 'pointer'
              }}
            />
          </div>

          {/* 3. Tasa de Cambio del Pago (Bs., máx. 2 decimales + selector $ / €) */}
          <div style={{ marginBottom: '18px' }}>
            <label style={{ display: 'block', fontWeight: 700, fontSize: '0.90rem', color: '#1e293b', marginBottom: '4px' }}>
              3. Tasa de Cambio Aplicada al Pago (Bs.):
            </label>
            <div style={{ fontSize: '0.78rem', color: '#64748b', marginBottom: '6px' }}>
              Ingrese la tasa en Bolívares (hasta 2 decimales) y seleccione <strong>$</strong> o <strong>€</strong> para registrarla en el resumen de pagos.
            </div>
            <div
              style={{
                display: 'flex',
                alignItems: 'stretch',
                border: '1.5px solid #cbd5e1',
                borderRadius: '10px',
                overflow: 'hidden',
                backgroundColor: '#ffffff'
              }}
            >
              <span
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  padding: '0 14px',
                  backgroundColor: '#f8fafc',
                  borderRight: '1px solid #e2e8f0',
                  fontFamily: "'JetBrains Mono', monospace",
                  fontWeight: 800,
                  fontSize: '0.92rem',
                  color: '#0f172a',
                  userSelect: 'none'
                }}
              >
                Bs.
              </span>

              <input
                type="text"
                inputMode="decimal"
                placeholder="Ej: 930.00"
                value={tasaPagoInput}
                onChange={(e) => {
                  const raw = e.target.value.replace(',', '.');
                  // Validación estricta: solo números positivos en Bs. con máximo 2 decimales
                  if (/^\d*(?:\.\d{0,2})?$/.test(raw)) {
                    setTasaPagoInput(raw);
                  }
                }}
                onBlur={() => {
                  const num = parseFloat(tasaPagoInput.replace(',', '.'));
                  if (!isNaN(num) && num > 0) {
                    setTasaPagoInput(num.toFixed(2));
                  }
                }}
                required
                style={{
                  flex: 1,
                  minWidth: 0,
                  padding: '10px 14px',
                  border: 'none',
                  outline: 'none',
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: '0.96rem',
                  fontWeight: 700,
                  color: '#0f172a',
                  backgroundColor: '#ffffff'
                }}
              />

              {/* Botones de divisa a la derecha: Dólar ($) y Euro (€) */}
              <div style={{ display: 'flex', borderLeft: '1px solid #cbd5e1', flexShrink: 0 }}>
                <button
                  type="button"
                  onClick={() => {
                    setMonedaTasaPago('USD');
                    setTasaPagoInput(tasaBCV.toFixed(2));
                  }}
                  title="Registrar tasa en Dólares ($)"
                  style={{
                    minWidth: '52px',
                    padding: '0 14px',
                    border: 'none',
                    borderRight: '1px solid #cbd5e1',
                    backgroundColor: monedaTasaPago === 'USD' ? '#059669' : '#f8fafc',
                    color: monedaTasaPago === 'USD' ? '#ffffff' : '#334155',
                    fontFamily: "'JetBrains Mono', monospace",
                    fontWeight: 800,
                    fontSize: '1.05rem',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                >
                  $
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMonedaTasaPago('EUR');
                    if (tasaEuroBCV && tasaEuroBCV > 0) {
                      setTasaPagoInput(tasaEuroBCV.toFixed(2));
                    }
                  }}
                  title="Registrar tasa en Euros (€)"
                  style={{
                    minWidth: '52px',
                    padding: '0 14px',
                    border: 'none',
                    backgroundColor: monedaTasaPago === 'EUR' ? '#0284c7' : '#f8fafc',
                    color: monedaTasaPago === 'EUR' ? '#ffffff' : '#334155',
                    fontFamily: "'JetBrains Mono', monospace",
                    fontWeight: 800,
                    fontSize: '1.05rem',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                >
                  €
                </button>
              </div>
            </div>
          </div>

          {/* 4. Banco Emisor */}
          <div style={{ marginBottom: '18px' }}>
            <label style={{ display: 'block', fontWeight: 700, fontSize: '0.90rem', color: '#1e293b', marginBottom: '6px' }}>
              4. Banco Emisor del Desembolso:
            </label>
            <select
              value={bancoOrigen}
              onChange={(e) => setBancoOrigen(e.target.value)}
              style={{
                width: '100%',
                padding: '10px 14px',
                borderRadius: '10px',
                border: '1.5px solid #cbd5e1',
                fontSize: '0.90rem',
                backgroundColor: '#ffffff',
                color: '#0f172a',
                fontWeight: 600
              }}
            >
              {BANCOS_VENEZOLANOS.map((banco) => (
                <option key={banco.codigo} value={banco.etiquetaCta}>
                  {banco.etiquetaCta}
                </option>
              ))}
            </select>
          </div>

          {/* 5. Referencia Operación */}
          <div style={{ marginBottom: '24px' }}>
            <label style={{ display: 'block', fontWeight: 700, fontSize: '0.90rem', color: '#1e293b', marginBottom: '6px' }}>
              5. Referencia de Transferencia / Orden de Pago:
            </label>
            <input
              type="text"
              placeholder="Ej: TRANSF-PROV-7712"
              value={referencia}
              onChange={(e) => setReferencia(e.target.value)}
              required
              style={{
                width: '100%',
                padding: '10px 14px',
                borderRadius: '10px',
                border: '1.5px solid #cbd5e1',
                fontSize: '0.90rem',
                boxSizing: 'border-box'
              }}
            />
          </div>

          {/* Botones */}
          <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
            <Button variant="secondary" size="md" type="button" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              size="lg"
              type="submit"
              disabled={compromisosLiberados.length === 0 && !compromisoInicialId}
            >
              Confirmar Desembolso
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};
