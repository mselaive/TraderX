# Cuentas que necesita Tradex

Estas cuentas las creas tú: por seguridad, Claude no puede crear cuentas ni escribir contraseñas.
Cada paso termina con los valores que van en el archivo `.env` de la raíz del proyecto.

**Reglas de seguridad:**
- **No pegues las claves en el chat.** Basta con avisar "ya está la clave de X".
- El archivo `.env` nunca se sube a GitHub (ya está excluido en `.gitignore`).
- Si una clave se filtra, revócala en el sitio correspondiente y crea otra.

---

## Ahora

### 1. Anthropic (la IA)
Es lo único que falta para generar briefings con IA.

1. Entra a <https://console.anthropic.com> y crea tu cuenta.
2. **Billing:** carga créditos. Con US$ 10 alcanza para varias semanas de pruebas.
3. **Limits:** pon un límite de gasto mensual (por ejemplo US$ 50) para evitar sorpresas.
4. **API Keys → Create Key:** llámala `tradex-dev` y cópiala. Se muestra una sola vez.

```
ANTHROPIC_API_KEY=sk-ant-...
```

La API se paga aparte de una suscripción de Claude (Pro o Max).

### Telegram (avisos) — listo
El bot se llama **@TraderX_CL_Bot**. Se crea con **@BotFather** (`/newbot`) y el token va en `.env`.
Si el token se filtra, en @BotFather usa `/revoke` y pega el nuevo.

```
TELEGRAM_BOT_TOKEN=123456789:ABC...
TELEGRAM_BOT_USERNAME=TraderX_CL_Bot
```

Para que funcione, deja corriendo `npm run telegram`. Cada persona conecta su chat desde la web, en
**Preferencias → Avisos por Telegram → Conectar Telegram**, y toca **Iniciar** en el bot.

### 2. GitHub (guardar el código)

1. Crea tu cuenta en <https://github.com> si no tienes.
2. **New repository:** nombre `tradex`, **privado**, sin README ni .gitignore (el proyecto ya los tiene).
3. Pasa la URL del repositorio (por ejemplo `https://github.com/tu-usuario/tradex`) y lo conectamos. La primera vez que se suba el código, Windows abrirá el navegador para que inicies sesión en GitHub.

---

## Cuando publiquemos la web

Mientras desarrollamos, Supabase corre en tu computador con Docker, así que todavía no hace falta la cuenta en la nube.

### Supabase en la nube

1. Entra a <https://supabase.com> y crea tu cuenta (puedes entrar con GitHub).
2. **New project:**
   - Nombre: `tradex`.
   - Contraseña de la base de datos: genera una fuerte y guárdala en tu gestor de contraseñas.
   - Región: **Central EU (Frankfurt)**. El motor va a correr en Europa porque Binance bloquea servidores de EE.UU.
3. **Project Settings → API Keys:** copia la *Project URL*, la *publishable key* y la *secret key*.
4. Botón **Connect** → **Session pooler** → copia la URI y reemplaza `[YOUR-PASSWORD]` por la contraseña del paso 2.
5. **Authentication → Email Templates:** copia el contenido de `supabase/templates/confirmacion.html` en *Confirm signup* y el de `supabase/templates/recuperacion.html` en *Reset password*.
6. **Authentication → URL Configuration:** en *Site URL* pon la dirección donde quede publicada la web.

Estas claves no van en tu `.env` local: se configuran en Vercel (la web) y en el servidor del motor.

### Otras

| Cuenta | Para qué | Cuándo |
|---|---|---|
| Vercel | Publicar la web | Al publicar |
| Railway, Fly.io o Hetzner (región Europa) | Servidor 24/7 del motor | Cuando el briefing corra solo cada día |
| Bot de Telegram (@BotFather) | Avisos del briefing | Listo: @TraderX_CL_Bot |
| Dominio | Dirección propia, por ejemplo `tradex.app` | Opcional |
| CoinGecko Demo API | Evitar límites de uso en datos globales | Opcional |
