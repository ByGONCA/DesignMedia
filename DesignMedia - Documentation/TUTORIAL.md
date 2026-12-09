# Tutorial de Utilização — DesignMedia

Guia prático para usar todas as funcionalidades da aplicação no dia a dia.

---

## 1. Como abrir a aplicação
No PowerShell, dentro da pasta `C:\Users\gonca\Projects\DesignMedia`:
```powershell
npm run app
```
- A janela desktop abre automaticamente com **Hot Reload** (qualquer atualização no código reflete-se na hora sem precisares de fechar a app).
- Para correr em modo de produção (mais leve ainda em RAM/CPU): `npm run app:prod` ou duplo clique em `start.bat`.

---

## 2. Como fazer Upload de Imagens, Vídeos e Links
Podes adicionar referências de **4 formas diferentes**:
1. **Colar (`Ctrl + V`)**: Copia qualquer imagem/screenshot (ex: `Win + Shift + S`) ou link (X/Twitter, YouTube, Dribbble, etc.) e faz `Ctrl + V` em qualquer sítio da app.
2. **Arrastar e Largar (Drag & Drop)**: Arrasta imagens, vídeos ou links diretamente para cima da janela do DesignMedia.
3. **Botão Direito do Rato** *(dentro de Collections)*: Clica com o botão direito em qualquer espaço vazio dentro da aba **Collections** (ou dentro de uma coleção aberta) e escolhe **Upload Files** ou **Wrap Social / Web Link**.
4. **Tecla `N`**: Prime a tecla `N` para abrir rapidamente a janela de Upload / Wrap Link.

> Todos os ficheiros ficam guardados localmente na pasta `data/uploads/` e os metadados em `data/vault.json`.

---

## 3. Como funcionam as Collections (estilo Spotify)
- **Criar Coleção**: Vai a **Collections**, clica com o **botão direito do rato** e escolhe **New Collection**.
- **Capa automática**: À medida que adicionas imagens à coleção, a capa transforma-se automaticamente numa colagem **2×2 estilo Spotify** com os primeiros 4 conteúdos.
- **Mover ou Guardar**: Clica com o botão direito em qualquer card (no **Discover** ou noutra coleção) e escolhe **Save to Collection ▸** para o enviar para a coleção que quiseres.
- **Zoom dos Cards**: Usa o slider no canto superior direito para ajustar o número de colunas (2 a 6 colunas). A preferência fica guardada automaticamente.

---

## 4. Discover & `freeapi.so`
- A aba **Discover** puxa referências reais de design (Dribbble, etc.) e permite filtrar por categoria (`Landing page`, `UI component`, `Branding`, `Mobile app`, etc.).
- Para guardar um item do Discover: clica no botão verde **`+ Save`** no card ou clica com o **botão direito → Save to Collection**.
- **Ligar `freeapi.so` ou outro feed JSON**: Vai a **Settings → Discover & APIs** e cola o URL do teu endpoint (e API Key se necessário). Clica em **Refresh** no Discover para atualizar.

---

## 5. Pesquisa Rápida (`Ctrl + K`) & Ask Your Library
- **`Ctrl + K`** (ou clica na barra **Search** no topo): Abre a pesquisa rápida por título, tags, categoria, plataforma ou coleções. Usa `↑` `↓` e `Enter` para abrir.
- **Ask your library** (ícone do painel direito no canto superior direito): Abre o assistente de IA local para fazer perguntas sobre a tua biblioteca (ex: *"dark landing pages"*, *"blue palette"*).

---

## 6. Configurar IA Local (Ollama) e Tema (Light / Dark / System)
Abre **Settings** (ícone de roda dentada na barra lateral):
- **Local AI (Ollama)**:
  - Se não tiveres o Ollama instalado, clica em **Install Ollama Automatically**.
  - Se estiver instalado mas parado, clica em **Start Ollama**.
  - Para análise visual de imagens (auto-título, descrição e tags), clica em **Download Vision AI (`qwen2.5vl:3b`)**.
- **Appearance (Tema)**:
  - Escolhe entre **System (Default)** (segue o tema do Windows), **Dark** ou **Light**.
