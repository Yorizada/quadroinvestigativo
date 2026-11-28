const MODULE_ID = "quadro-investigativo";
const FLAG_BOARD = "isBoard";
const FLAG_CARDS = "cards";

const { ApplicationV2, DialogV2 } = foundry.applications.api;

/* -------------------------------------------- */
/*  Dados: o quadro fica salvo em um JournalEntry */
/* -------------------------------------------- */

function findBoardEntry() {
  return game.journal.find((j) => j.getFlag(MODULE_ID, FLAG_BOARD));
}

async function getOrCreateBoardEntry() {
  let entry = findBoardEntry();
  if (!entry) {
    entry = await JournalEntry.create({
      name: "Quadro Investigativo",
      flags: { [MODULE_ID]: { [FLAG_BOARD]: true, [FLAG_CARDS]: [] } }
    });
  }
  return entry;
}

/* -------------------------------------------- */
/*  Janela do quadro                              */
/* -------------------------------------------- */

class QuadroInvestigativo extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "quadro-investigativo",
    classes: ["quadro-investigativo"],
    tag: "div",
    window: { title: "Quadro Investigativo", resizable: true },
    position: { width: 960, height: 680 }
  };

  constructor(entry, options = {}) {
    super(options);
    this.entry = entry;
    this.cards = foundry.utils.deepClone(entry.getFlag(MODULE_ID, FLAG_CARDS) ?? []);
    this.surface = null;
  }

  /** Monta a estrutura da janela (sem Handlebars, para manter simples). */
  async _renderHTML(context, options) {
    const root = document.createElement("div");
    root.className = "qi-root";

    const toolbar = document.createElement("div");
    toolbar.className = "qi-toolbar";

    const addButton = document.createElement("button");
    addButton.type = "button";
    addButton.className = "qi-add-card";
    addButton.innerHTML = '<i class="fa-solid fa-note-sticky"></i> Novo card';
    toolbar.append(addButton);

    const viewport = document.createElement("div");
    viewport.className = "qi-viewport";
    const surface = document.createElement("div");
    surface.className = "qi-surface";
    viewport.append(surface);

    root.append(toolbar, viewport);
    return root;
  }

  _replaceHTML(result, content, options) {
    content.replaceChildren(result);
  }

  /** Depois de desenhar a janela, liga os botões e desenha os cards salvos. */
  _onRender(context, options) {
    const root = this.element.querySelector(".qi-root");
    this.surface = root.querySelector(".qi-surface");

    root.querySelector(".qi-add-card").addEventListener("click", () => this.#addCard());

    for (const card of this.cards) this.surface.append(this.#buildCard(card));
  }

  /* ----------- salvar ----------- */

  async #save() {
    await this.entry.setFlag(MODULE_ID, FLAG_CARDS, this.cards);
  }

  /* ----------- criar / apagar ----------- */

  async #addCard() {
    const offset = (this.cards.length % 8) * 28;
    const card = {
      id: foundry.utils.randomID(),
      x: 40 + offset,
      y: 40 + offset,
      title: "",
      body: ""
    };
    this.cards.push(card);
    const element = this.#buildCard(card);
    this.surface.append(element);
    element.querySelector(".qi-card-title").focus();
    await this.#save();
  }

  async #deleteCard(card, element) {
    const confirmed = await DialogV2.confirm({
      window: { title: "Apagar card" },
      content: "<p>Apagar este card? Essa ação não pode ser desfeita.</p>",
      rejectClose: false
    });
    if (!confirmed) return;
    this.cards = this.cards.filter((c) => c.id !== card.id);
    element.remove();
    await this.#save();
  }

  /* ----------- desenhar um card ----------- */

  #buildCard(card) {
    const element = document.createElement("div");
    element.className = "qi-card";
    element.dataset.cardId = card.id;
    element.style.left = `${card.x}px`;
    element.style.top = `${card.y}px`;

    const header = document.createElement("div");
    header.className = "qi-card-header";
    header.title = "Arraste para mover";

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "qi-card-delete";
    remove.title = "Apagar card";
    remove.innerHTML = '<i class="fa-solid fa-xmark"></i>';
    remove.addEventListener("click", () => this.#deleteCard(card, element));
    header.append(remove);

    const title = document.createElement("input");
    title.type = "text";
    title.className = "qi-card-title";
    title.placeholder = "Título";
    title.value = card.title;
    title.addEventListener("change", () => {
      card.title = title.value;
      this.#save();
    });

    const body = document.createElement("textarea");
    body.className = "qi-card-body";
    body.placeholder = "Escreva aqui…";
    body.value = card.body;
    body.addEventListener("change", () => {
      card.body = body.value;
      this.#save();
    });

    element.append(header, title, body);
    this.#enableDrag(card, element, header);
    return element;
  }

  /* ----------- arrastar ----------- */

  #enableDrag(card, element, handle) {
    handle.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      if (event.target.closest("button")) return;
      event.preventDefault();

      handle.setPointerCapture(event.pointerId);
      const startX = event.clientX;
      const startY = event.clientY;
      const originX = card.x;
      const originY = card.y;

      // Traz o card clicado para a frente dos outros
      this.surface.append(element);

      const onMove = (e) => {
        card.x = Math.max(0, Math.round(originX + (e.clientX - startX)));
        card.y = Math.max(0, Math.round(originY + (e.clientY - startY)));
        element.style.left = `${card.x}px`;
        element.style.top = `${card.y}px`;
      };

      const onUp = () => {
        handle.removeEventListener("pointermove", onMove);
        handle.removeEventListener("pointerup", onUp);
        handle.removeEventListener("pointercancel", onUp);

        // A ordem no DOM mudou (card na frente): reflete isso na lista salva
        this.cards = this.cards.filter((c) => c.id !== card.id);
        this.cards.push(card);
        this.#save();
      };

      handle.addEventListener("pointermove", onMove);
      handle.addEventListener("pointerup", onUp);
      handle.addEventListener("pointercancel", onUp);
    });
  }
}

/* -------------------------------------------- */
/*  Abrir o quadro                                */
/* -------------------------------------------- */

let currentApp = null;

async function openBoard() {
  if (!game.user.isGM) {
    ui.notifications.warn("Por enquanto, o Quadro Investigativo é só para o mestre.");
    return;
  }
  if (currentApp?.rendered) {
    currentApp.bringToFront();
    return;
  }
  const entry = await getOrCreateBoardEntry();
  currentApp = new QuadroInvestigativo(entry);
  await currentApp.render({ force: true });
}

Hooks.once("init", () => {
  game.modules.get(MODULE_ID).api = { open: openBoard };

  game.keybindings.register(MODULE_ID, "abrir-quadro", {
    name: "Abrir o Quadro Investigativo",
    editable: [{ key: "KeyQ", modifiers: ["Alt"] }],
    onDown: () => {
      openBoard();
      return true;
    }
  });
});
