/**
 * IMSAS · Sistema de Gestión de Producción
 * app.js — Sesión, autenticación y utilidades compartidas.
 *
 * La autenticación delega en imsasAuthLogin() (api.js) que llama a
 * POST /api/v1/auth/login con JWT. La sesión resultante se guarda en
 * localStorage igual que antes para que los x-data de Alpine.js puedan
 * leerla sin cambios en las páginas que solo muestran info de sesión.
 *
 * REQUIERE: api.js cargado antes que este archivo.
 */

const IMSAS_SESSION_KEY = 'imsas_session';

// ─── Validación de formularios (regex compartidas) ───────────────────────────

const IMSAS_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const IMSAS_TELEFONO_CO_REGEX = /^(3\d{9}|60\d{8})$/;

/**
 * Antepone https:// a una URL si no trae protocolo. Cadena vacía se retorna igual.
 */
function imsasNormalizarUrl(url) {
  const valor = (url ?? '').trim();
  if (!valor) return valor;
  return /^https?:\/\//i.test(valor) ? valor : `https://${valor}`;
}

// ─── Gestión de sesión ───────────────────────────────────────────────────────

/**
 * Retorna la sesión activa o null.
 * @returns {{ email, name, role, roleLabel, initials } | null}
 */
function imsasGetSession() {
  try {
    return JSON.parse(localStorage.getItem(IMSAS_SESSION_KEY));
  } catch {
    return null;
  }
}

/**
 * Llama al backend con las credenciales, almacena el token JWT y la sesión.
 * Retorna el objeto de sesión en caso de éxito, o lanza un error.
 *
 * @param {string} email
 * @param {string} password
 * @returns {Promise<{ email, name, role, roleLabel, initials }>}
 */
async function imsasLogin(email, password) {
  const loginData = await imsasAuthLogin(email.trim().toLowerCase(), password);

  // loginData es el LoginResponse del backend: { token, tipo, id, nombre, email, rol }
  imsasSetToken(loginData.token);

  const session = {
    id:        loginData.id,
    email:     loginData.email,
    name:      loginData.nombre,
    role:      loginData.rol,
    roleLabel: _rolLabel(loginData.rol),
    initials:  _initials(loginData.nombre)
  };

  localStorage.setItem(IMSAS_SESSION_KEY, JSON.stringify(session));
  return session;
}

/**
 * Cierra sesión: limpia token + sesión y redirige al login.
 */
function imsasLogout() {
  imsasClearToken();
  localStorage.removeItem(IMSAS_SESSION_KEY);
  const inPages = window.location.pathname.includes('/pages/');
  window.location.href = inPages ? '../index.html' : 'index.html';
}

/**
 * Verifica que haya sesión activa.
 * Si no hay, redirige al login y retorna null.
 * Llamar en el init() del x-data de cada página protegida.
 */
function imsasRequireAuth() {
  const session = imsasGetSession();
  if (!session || !imsasGetToken()) {
    imsasLogout();
    return null;
  }
  return session;
}

// ─── Helpers internos ────────────────────────────────────────────────────────

function _rolLabel(rol) {
  const labels = {
    SUPERADMIN: 'Super Administrador',
    ADMIN:      'Administrador',
    MANAGER:    'Operario líder',
    OPERATOR:   'Operario',
    SALES_REP:  'Asesor Comercial'
  };
  return labels[rol] ?? rol;
}

function _initials(nombre) {
  if (!nombre) return '?';
  return nombre
    .split(' ')
    .slice(0, 2)
    .map(p => p[0]?.toUpperCase() ?? '')
    .join('');
}

// ─── Guard de autenticación temprana ─────────────────────────────────────────
//
// Se ejecuta de forma SÍNCRONA en el <head> (app.js no tiene defer),
// antes de que el browser renderice el <body>.
// Cubre todas las páginas bajo /pages/ sin modificar ningún HTML individual.
// window.location.replace() evita que la URL protegida quede en el historial.
// ─────────────────────────────────────────────────────────────────────────────
;(function imsasEarlyAuthGuard() {
  if (!window.location.pathname.includes('/pages/')) return;
  if (!imsasGetSession() || !imsasGetToken()) {
    window.location.replace('../index.html');
  }
})();

// ─── Datos de página: empresa-form.html ──────────────────────────────────────
//
// Extraído de x-data inline: una comilla doble literal dentro de un mensaje de
// validación (línea "Debe ser "+" seguido...") cerraba prematuramente el
// atributo HTML x-data="...", porque el parser HTML no distingue esa comilla
// de la que delimita el atributo. Al vivir en un archivo .js real, ya no hay
// conflicto posible con los delimitadores de atributos HTML.
function empresaFormData() {
  return {
    sidebarOpen: window.innerWidth >= 1024,
    session: null,
    empresaId: null,
    isEdit: false,
    loading: false,
    saving: false,
    saved: false,
    error: null,
    contactos: [],
    marcas: [],
    paises: [],
    departamentos: [],
    ciudades: [],
    form: {
      tipoDocumento: 'NIT',
      numeroDocumento: '',
      digitoVerificacion: null,
      razonSocial: '',
      tipoEmpresa: 'SAS',
      tipoEmpresaOtro: '',
      direccion: '',
      paisId: '',
      pais: '',
      departamento: '',
      ciudad: '',
      telefonoIndicativo: '+57',
      telefono: '',
      sitioWeb: '',
      diaCierreContable: null,
      emailEmpresa: '',
      emailFacturacion: '',
      mismoEmailFacturacion: false
    },
    errors: {},
    calcularDigitoVerificacionSugerido() {
      const nit = (this.form.numeroDocumento || '').replace(/\D/g, '');
      if (!nit) return;
      const pesos = [3,7,13,17,19,23,29,37,41,43,47,53,59,67,71];
      let suma = 0;
      for (let i = 0; i < nit.length && i < pesos.length; i++) {
        suma += parseInt(nit[nit.length - 1 - i], 10) * pesos[i];
      }
      const resto = suma % 11;
      this.form.digitoVerificacion = resto < 2 ? resto : 11 - resto;
    },
    validate() {
      this.errors = {};

      if (!this.form.tipoDocumento) this.errors.tipoDocumento = 'Requerido';

      const nd = this.form.numeroDocumento.trim().replace(/\s+/g, '');
      if (!nd) this.errors.numeroDocumento = 'El número de documento es requerido';
      else if (nd.length < 6 || nd.length > 15) this.errors.numeroDocumento = 'Debe tener entre 6 y 15 caracteres';
      else if (this.form.tipoDocumento === 'PASAPORTE') {
        if (!/^[A-Za-z0-9]+$/.test(nd)) this.errors.numeroDocumento = 'Solo letras y números';
      } else if (!/^\d+$/.test(nd)) {
        this.errors.numeroDocumento = 'Solo dígitos para este tipo de documento';
      }

      if (this.form.tipoDocumento === 'NIT') {
        if (this.form.digitoVerificacion === null || this.form.digitoVerificacion === '') {
          this.errors.digitoVerificacion = 'Requerido para NIT';
        } else {
          const dv = parseInt(this.form.digitoVerificacion, 10);
          if (isNaN(dv) || dv < 0 || dv > 9) this.errors.digitoVerificacion = 'Debe ser un dígito entre 0 y 9';
        }
      }

      const rs = this.form.razonSocial.trim();
      if (!rs) this.errors.razonSocial = 'La razón social es requerida';
      else if (rs.length < 3 || rs.length > 200) this.errors.razonSocial = 'Debe tener entre 3 y 200 caracteres';

      if (!this.form.tipoEmpresa) this.errors.tipoEmpresa = 'Requerido';
      if (this.form.tipoEmpresa === 'OTRO') {
        const otro = this.form.tipoEmpresaOtro.trim();
        if (!otro) this.errors.tipoEmpresaOtro = 'Requerido cuando el tipo es Otro';
        else if (otro.length < 6 || otro.length > 40) this.errors.tipoEmpresaOtro = 'Debe tener entre 6 y 40 caracteres';
      }

      if (!this.form.direccion.trim()) this.errors.direccion = 'La dirección es requerida';
      else if (this.form.direccion.length > 200) this.errors.direccion = 'Máximo 200 caracteres';

      if (!this.form.ciudad) this.errors.ciudad = 'La ciudad es requerida';
      if (!this.form.departamento) this.errors.departamento = 'El departamento es requerido';

      const tel = this.form.telefono.replace(/[\s\-()]/g, '');
      if (!tel) this.errors.telefono = 'El teléfono es requerido';
      else if (!this.form.telefonoIndicativo || this.form.telefonoIndicativo === '+57') {
        if (!IMSAS_TELEFONO_CO_REGEX.test(tel)) this.errors.telefono = 'Formato inválido para +57 (celular: 3XXXXXXXXX, fijo: 60XXXXXXXX)';
      } else if (!/^\d{6,15}$/.test(tel)) {
        this.errors.telefono = 'Solo dígitos, entre 6 y 15 caracteres';
      }

      const indicativo = (this.form.telefonoIndicativo || '').trim();
      if (indicativo && !/^\+\d{1,4}$/.test(indicativo)) {
        this.errors.telefonoIndicativo = 'Debe ser "+" seguido de 1 a 4 dígitos';
      }

      if (this.form.sitioWeb && this.form.sitioWeb.trim()) {
        this.form.sitioWeb = imsasNormalizarUrl(this.form.sitioWeb);
        if (this.form.sitioWeb.length > 200) this.errors.sitioWeb = 'Máximo 200 caracteres';
        else if (!/^https?:\/\/[^\s]+\.[^\s]+$/i.test(this.form.sitioWeb)) this.errors.sitioWeb = 'URL inválida';
      }

      if (!this.form.pais) this.errors.pais = 'Selecciona un país';

      if (!this.form.emailEmpresa.trim()) this.errors.emailEmpresa = 'El correo de la empresa es requerido';
      else if (!IMSAS_EMAIL_REGEX.test(this.form.emailEmpresa.trim())) this.errors.emailEmpresa = 'Formato de correo inválido';

      if (!this.form.emailFacturacion.trim()) this.errors.emailFacturacion = 'El correo de facturación es requerido';
      else if (!IMSAS_EMAIL_REGEX.test(this.form.emailFacturacion.trim())) this.errors.emailFacturacion = 'Formato de correo inválido';

      if (this.form.diaCierreContable !== null && this.form.diaCierreContable !== '') {
        const dia = parseInt(this.form.diaCierreContable, 10);
        if (isNaN(dia) || dia < 1 || dia > 31) this.errors.diaCierreContable = 'Debe ser un día entre 1 y 31';
      }
      return Object.keys(this.errors).length === 0;
    },
    async onPaisChange() {
      this.form.departamento = '';
      this.form.ciudad = '';
      this.ciudades = [];
      if (!this.form.paisId) {
        this.departamentos = [];
        this.form.pais = '';
        return;
      }
      const selected = this.paises.find(p => p.id == this.form.paisId);
      this.form.pais = selected ? selected.nombre : '';
      try {
        this.departamentos = await imsasApi(`/geo/departamentos?paisId=${this.form.paisId}`);
      } catch (_) { this.departamentos = []; }
    },
    async onDepartamentoChange() {
      this.form.ciudad = '';
      if (!this.form.departamento) { this.ciudades = []; return; }
      const dep = this.departamentos.find(d => d.nombre === this.form.departamento);
      if (!dep) { this.ciudades = []; return; }
      try {
        this.ciudades = await imsasApi(`/geo/ciudades?departamentoId=${dep.id}`);
      } catch (_) { this.ciudades = []; }
    },
    async save() {
      if (!this.validate()) return;
      this.saving = true;
      this.error = null;
      try {
        if (this.isEdit) {
          await ImsasEmpresas.actualizar(this.empresaId, this.form);
        } else {
          await ImsasEmpresas.crear(this.form);
        }
        this.saved = true;
        setTimeout(() => { window.location.href = 'empresas.html'; }, 1500);
      } catch (err) {
        this.error = imsasErrorMsg(err);
      } finally {
        this.saving = false;
      }
    },
    async init() {
      this.session = imsasRequireAuth();
      if (!this.session) return;

      // Cargar lista de países (endpoint público, no requiere auth)
      try {
        this.paises = await imsasApi('/geo/paises');
      } catch (_) { this.paises = []; }

      const params = new URLSearchParams(window.location.search);
      this.empresaId = params.get('id');
      if (this.empresaId) {
        this.isEdit = true;
        this.loading = true;
        try {
          const emp = await ImsasEmpresas.obtener(this.empresaId);
          this.form = {
            tipoDocumento:        emp.tipoDocumento,
            numeroDocumento:      emp.numeroDocumento,
            digitoVerificacion:   emp.digitoVerificacion    ?? null,
            razonSocial:          emp.razonSocial,
            tipoEmpresa:          emp.tipoEmpresa,
            tipoEmpresaOtro:      emp.tipoEmpresaOtro       ?? '',
            direccion:            emp.direccion             ?? '',
            paisId:               '',
            pais:                 emp.pais                  ?? '',
            departamento:         emp.departamento          ?? '',
            ciudad:               emp.ciudad                ?? '',
            telefonoIndicativo:   emp.telefonoIndicativo    ?? '+57',
            telefono:             emp.telefono              ?? '',
            sitioWeb:             emp.sitioWeb              ?? '',
            diaCierreContable:    emp.diaCierreContable     ?? null,
            emailEmpresa:         emp.emailEmpresa          ?? '',
            emailFacturacion:     emp.emailFacturacion      ?? '',
            mismoEmailFacturacion: false
          };

          // Reconstruir cascada a partir de los valores guardados
          if (emp.pais) {
            const paisEncontrado = this.paises.find(p => p.nombre === emp.pais);
            if (paisEncontrado) {
              this.form.paisId = paisEncontrado.id;
              try {
                this.departamentos = await imsasApi(`/geo/departamentos?paisId=${paisEncontrado.id}`);
              } catch (_) { this.departamentos = []; }

              if (emp.departamento) {
                const depEncontrado = this.departamentos.find(d => d.nombre === emp.departamento);
                if (depEncontrado) {
                  try {
                    this.ciudades = await imsasApi(`/geo/ciudades?departamentoId=${depEncontrado.id}`);
                  } catch (_) { this.ciudades = []; }
                }
              }
            }
          }

          const [ctRes, mRes] = await Promise.all([
            ImsasContactos.listarPorEmpresa(this.empresaId),
            ImsasMarcas.listarPorEmpresa(this.empresaId)
          ]);
          this.contactos = ctRes.content ?? ctRes;
          this.marcas    = mRes.content  ?? mRes;
        } catch (err) {
          this.error = imsasErrorMsg(err);
        } finally {
          this.loading = false;
        }
      }
    }
  };
}
