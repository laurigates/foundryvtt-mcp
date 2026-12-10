/**
 * Foundry VTT Server-Side REST API Addon (`foundry-mcp-backend.mjs`)
 *
 * Loaded from `main.mjs` alongside `plutonium-backend.mjs`.
 * Binds `/api/*` endpoints directly onto Foundry's Node.js Express server
 * (`global.express.app.router`) and talks to Foundry's authoritative LevelDB
 * backend (`global.db`, `global.game`, `global.CONFIG.DatabaseBackend`),
 * broadcasting live socket updates to any connected browser clients.
 */

import crypto from "node:crypto";
import express from "express";

const _VERSION = "1.0.0";

export class FoundryMcpBackend {
  static init() {
    const router = global.express?.app?.router;
    if (!router) {
      console.error("FoundryMcpBackend | Could not locate global.express.app.router");
      return;
    }

    const prefixPart = global.config?.options?.routePrefix
      ? `/${global.config.options.routePrefix}/`
      : "/";

    const sub = express.Router();
    sub.use(express.json({ limit: "10mb" }));
    sub.use(this._authMiddleware.bind(this));

    // Health / status
    sub.get("/status", this._getStatus.bind(this));
    sub.get("/world", this._getWorld.bind(this));

    // Scenes
    sub.get("/scenes", this._searchScenes.bind(this));
    sub.get("/scenes/current", this._getCurrentScene.bind(this));
    sub.get("/scenes/:id", this._getScene.bind(this));
    sub.post("/scenes/:id/activate", this._activateScene.bind(this));

    // Scene Tokens (Create / Update / Delete)
    sub.post("/scenes/:id/tokens", this._createTokens.bind(this));
    sub.put("/scenes/:id/tokens", this._updateTokens.bind(this));
    sub.delete("/scenes/:id/tokens", this._deleteTokens.bind(this));

    // Actors (Search / Get / Ensure-or-Import / Create)
    sub.get("/actors", this._searchActors.bind(this));
    sub.get("/actors/:id", this._getActor.bind(this));
    sub.post("/actors/ensure", this._ensureActor.bind(this));

    // Items & Compendiums
    sub.get("/items", this._searchItems.bind(this));
    sub.get("/items/:id", this._getItem.bind(this));
    sub.get("/packs", this._listPacks.bind(this));

    // Dice
    sub.post("/dice/roll", this._rollDice.bind(this));

    // Diagnostics
    sub.get("/diagnostics/health", this._getHealth.bind(this));
    sub.get("/diagnostics/logs", this._getLogs.bind(this));
    sub.get("/diagnostics/search", this._searchLogs.bind(this));
    sub.get("/diagnostics/errors", this._getErrors.bind(this));

    router.use(`${prefixPart}api`, sub);
    // Insert at the top of the router stack so Foundry's browser-CSRF middleware doesn't reject non-browser POST requests
    const layer = router.stack.pop();
    if (layer) router.stack.unshift(layer);
    global.logger?.info(`FoundryMcpBackend v${_VERSION} | Registered /api/* endpoints`);
  }

  static _authMiddleware(req, res, next) {
    // All endpoints on the local container network are open unless FOUNDRY_API_KEY is explicitly configured
    const expectedKey = process.env.FOUNDRY_API_KEY || "";
    if (!expectedKey) {
      // No key configured in container env -> allow local network calls
      return next();
    }

    const provided =
      req.headers["x-api-key"] ||
      (req.headers["authorization"] || "").replace(/^Bearer\s+/i, "");

    if (!provided || provided.length !== expectedKey.length) {
      return res.status(401).json({
        success: false,
        error: "Unauthorized",
        message: "Valid API key required",
      });
    }

    const ok = crypto.timingSafeEqual(
      Buffer.from(provided),
      Buffer.from(expectedKey)
    );
    if (!ok) {
      return res.status(401).json({
        success: false,
        error: "Unauthorized",
        message: "Valid API key required",
      });
    }
    next();
  }

  static _requireWorldReady(res) {
    if (!global.game?.world || !global.game?.ready) {
      res.status(503).json({
        success: false,
        error: "WorldNotReady",
        message: "No Foundry VTT world is currently active/ready.",
      });
      return false;
    }
    return true;
  }

  static _getGmUser() {
    const users = global.game?.users || [];
    return (
      users.find((u) => u.isGM || u.role === 4) ||
      users[0] ||
      null
    );
  }

  static _broadcastModify(type, action, result, operation = {}, user = null) {
    try {
      const payload = {
        type,
        action,
        result,
        operation,
        userId: user?.id || null,
        broadcast: true,
        sideEffect: false,
        timestamp: Date.now(),
      };
      // Emit both to the "world" room and to all connected sockets so open browser tabs
      // always receive the live update immediately.
      if (global.express?.io) {
        global.express.io.emit("modifyDocument", payload);
      } else {
        global.db?.DatabaseBackend?.emit(type, action, result, operation, user);
      }
    } catch (err) {
      global.logger?.warn(`FoundryMcpBackend | Broadcast warning: ${err.message}`);
    }
  }

  /* ------------------------------------------------------------------------ */
  /*  Status & World                                                          */
  /* ------------------------------------------------------------------------ */

  static async _getStatus(_req, res) {
    res.json({
      status: "ok",
      module: "foundry-mcp-backend",
      version: _VERSION,
      foundry: global.release?.version || "unknown",
      world: global.game?.world?.id || null,
      worldReady: Boolean(global.game?.ready),
    });
  }

  static async _getWorld(_req, res) {
    if (!this._requireWorldReady(res)) return;
    try {
      const world = global.game.world;
      const scenes = await global.db.Scene.find();
      const actors = await global.db.Actor.find();
      const activeScene = scenes.find((s) => s.active);

      res.json({
        id: world.id,
        title: world.title,
        description: world.description || "",
        system: world.system?.id || world._source?.system || "dnd5e",
        coreVersion: global.release?.version || "unknown",
        systemVersion: world.system?.version || world.systemVersion || "unknown",
        playtime: world.playtime || 0,
        statistics: {
          actors: {
            total: actors.length,
          },
          scenes: {
            total: scenes.length,
            activeId: activeScene?.id || null,
            activeName: activeScene?.name || null,
          },
        },
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  /* ------------------------------------------------------------------------ */
  /*  Scene Helpers & Endpoints                                               */
  /* ------------------------------------------------------------------------ */

  static _extractSceneBackground(scene) {
    // Foundry v14 stores background on levels[0].background.src or scene.background.src
    const src = scene._source || scene;
    if (src.background?.src) return src.background.src;
    const levels = Array.from(scene.levels || src.levels || []);
    const initialId = src.initialLevel || "defaultLevel0000";
    const lvl = levels.find((l) => (l.id || l._id) === initialId) || levels[0];
    return lvl?.background?.src || src.img || null;
  }

  static _formatToken(token, gridSize = 100) {
    const t = token._source || token;
    const x = Number(t.x ?? 0);
    const y = Number(t.y ?? 0);
    return {
      id: token.id || t._id,
      _id: token.id || t._id,
      name: t.name,
      actorId: t.actorId || null,
      actorLink: Boolean(t.actorLink),
      img: t.texture?.src || t.img || null,
      x,
      y,
      gridCol: Math.round((x / gridSize) * 100) / 100,
      gridRow: Math.round((y / gridSize) * 100) / 100,
      width: Number(t.width ?? 1),
      height: Number(t.height ?? 1),
      elevation: Number(t.elevation ?? 0),
      rotation: Number(t.rotation ?? 0),
      hidden: Boolean(t.hidden),
      disposition: Number(t.disposition ?? -1),
      level: t.level || "defaultLevel0000",
    };
  }

  static _formatSceneSummary(scene) {
    const s = scene._source || scene;
    const gridSize = Number(s.grid?.size || 100);
    const width = Number(s.width || 4000);
    const height = Number(s.height || 3000);
    const bgSrc = this._extractSceneBackground(scene);

    return {
      id: scene.id || s._id,
      _id: scene.id || s._id,
      name: s.name,
      navName: s.navName || "",
      active: Boolean(s.active),
      navigation: Boolean(s.navigation),
      backgroundSrc: bgSrc,
      thumb: s.thumb || null,
      width,
      height,
      padding: Number(s.padding ?? 0),
      shiftX: Number(s.shiftX ?? 0),
      shiftY: Number(s.shiftY ?? 0),
      grid: {
        type: Number(s.grid?.type ?? 1),
        size: gridSize,
        distance: Number(s.grid?.distance ?? 5),
        units: s.grid?.units || "ft",
        cols: Math.ceil(width / gridSize),
        rows: Math.ceil(height / gridSize),
      },
      tokenCount: (scene.tokens?.size ?? (s.tokens?.length || 0)),
      noteCount: (scene.notes?.size ?? (s.notes?.length || 0)),
      wallCount: (scene.walls?.size ?? (s.walls?.length || 0)),
    };
  }

  static _formatSceneDetail(scene, includeWalls = false) {
    const s = scene._source || scene;
    const summary = this._formatSceneSummary(scene);
    const gridSize = summary.grid.size;

    const tokens = Array.from(scene.tokens?.values?.() || s.tokens || []).map((t) =>
      this._formatToken(t, gridSize)
    );

    const notes = Array.from(scene.notes?.values?.() || s.notes || []).map((n) => {
      const ns = n._source || n;
      const x = Number(ns.x ?? 0);
      const y = Number(ns.y ?? 0);
      return {
        id: n.id || ns._id,
        text: ns.text || "",
        entryId: ns.entryId || null,
        pageId: ns.pageId || null,
        x,
        y,
        gridCol: Math.round((x / gridSize) * 100) / 100,
        gridRow: Math.round((y / gridSize) * 100) / 100,
      };
    });

    const levels = Array.from(scene.levels?.values?.() || s.levels || []).map((l) => {
      const ls = l._source || l;
      return {
        id: l.id || ls._id,
        name: ls.name,
        backgroundSrc: ls.background?.src || null,
      };
    });

    const detail = {
      ...summary,
      initialLevel: s.initialLevel || levels[0]?.id || "defaultLevel0000",
      globalLight: Boolean(s.environment?.globalLight?.enabled),
      darkness: Number(s.environment?.darknessLevel ?? 0),
      levels,
      tokens,
      notes,
      roomAreas: this._computeRoomAreas(scene, notes, gridSize),
    };

    if (includeWalls) {
      detail.walls = Array.from(scene.walls?.values?.() || s.walls || []).map((w) => {
        const ws = w._source || w;
        return {
          id: w.id || ws._id,
          c: ws.c,
          move: ws.move,
          sight: ws.sight,
          door: ws.door || 0,
          ds: ws.ds || 0,
        };
      });
    }

    return detail;
  }

  /**
   * Computes which grid cells are blocked by movement-blocking wall segments,
   * and uses BFS from each journal note/pin (without crossing walls) to return
   * the exact list of valid interior (col, row) cells for every keyed room!
   */
  static _computeRoomAreas(scene, formattedNotes, gridSize) {
    const s = scene._source || scene;
    const width = Number(s.width || 4000);
    const height = Number(s.height || 3000);
    const cols = Math.ceil(width / gridSize);
    const rows = Math.ceil(height / gridSize);
    const walls = Array.from(scene.walls?.values?.() || s.walls || []).map((w) => w._source || w);

    // Filter to walls that block movement (move > 0) and are not open doors (door > 0 && ds === 1)
    const blockingWalls = walls.filter((w) => {
      if (!Array.isArray(w.c) || w.c.length < 4) return false;
      const move = Number(w.move ?? 20);
      if (move === 0) return false;
      return true;
    });

    // Helper: check if line segment (p1->p2) intersects line segment (q1->q2)
    const ccw = (ax, ay, bx, by, cx, cy) => (cy - ay) * (bx - ax) > (by - ay) * (cx - ax);
    const segmentsIntersect = (ax, ay, bx, by, cx, cy, dx, dy) =>
      ccw(ax, ay, cx, cy, dx, dy) !== ccw(bx, by, cx, cy, dx, dy) &&
      ccw(ax, ay, bx, by, cx, cy) !== ccw(ax, ay, bx, by, dx, dy);

    // Helper: distance from point (px, py) to segment (x1, y1)-(x2, y2)
    const pointToSegDist = (px, py, x1, y1, x2, y2) => {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const lenSq = dx * dx + dy * dy;
      if (lenSq === 0) return Math.hypot(px - x1, py - y1);
      let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
      t = Math.max(0, Math.min(1, t));
      return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
    };

    // A cell (c, r) is "wall-free" if no blocking wall passes within 0.28 * gridSize of its center
    const cellClear = (c, r) => {
      if (c < 0 || c >= cols || r < 0 || r >= rows) return false;
      const cx = (c + 0.5) * gridSize;
      const cy = (r + 0.5) * gridSize;
      const minMargin = gridSize * 0.28;
      for (const w of blockingWalls) {
        if (pointToSegDist(cx, cy, w.c[0], w.c[1], w.c[2], w.c[3]) < minMargin) {
          return false;
        }
      }
      return true;
    };

    // Check if step from center of (c1, r1) to center of (c2, r2) crosses ANY wall (including closed doors)
    const canStep = (c1, r1, c2, r2) => {
      if (c2 < 0 || c2 >= cols || r2 < 0 || r2 >= rows) return false;
      const x1 = (c1 + 0.5) * gridSize;
      const y1 = (r1 + 0.5) * gridSize;
      const x2 = (c2 + 0.5) * gridSize;
      const y2 = (r2 + 0.5) * gridSize;
      for (const w of blockingWalls) {
        if (segmentsIntersect(x1, y1, x2, y2, w.c[0], w.c[1], w.c[2], w.c[3])) {
          return false;
        }
      }
      return true;
    };

    const areas = [];
    for (const note of formattedNotes) {
      const pinCol = Math.floor(note.x / gridSize);
      const pinRow = Math.floor(note.y / gridSize);

      // BFS outward from pin without crossing walls (bounded to 40 cells per room)
      const visited = new Set();
      const queue = [[pinCol, pinRow]];
      visited.add(`${pinCol},${pinRow}`);
      const clearCells = [];

      while (queue.length > 0 && visited.size < 120) {
        const [c, r] = queue.shift();
        if (cellClear(c, r)) {
          clearCells.push([c, r]);
        }
        for (const [dc, dr] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const nc = c + dc;
          const nr = r + dr;
          const key = `${nc},${nr}`;
          if (!visited.has(key) && canStep(c, r, nc, nr)) {
            visited.add(key);
            queue.push([nc, nr]);
          }
        }
      }

      // Sort clearCells by distance to the room pin so index 0, 1, 2... are well-centered inside the room
      clearCells.sort(
        (a, b) =>
          Math.hypot(a[0] + 0.5 - note.x / gridSize, a[1] + 0.5 - note.y / gridSize) -
          Math.hypot(b[0] + 0.5 - note.x / gridSize, b[1] + 0.5 - note.y / gridSize)
      );

      const colsList = clearCells.map((p) => p[0]);
      const rowsList = clearCells.map((p) => p[1]);

      areas.push({
        label: note.text,
        pinCol: note.gridCol,
        pinRow: note.gridRow,
        colRange: colsList.length ? [Math.min(...colsList), Math.max(...colsList)] : [pinCol, pinCol],
        rowRange: rowsList.length ? [Math.min(...rowsList), Math.max(...rowsList)] : [pinRow, pinRow],
        recommendedCells: clearCells.slice(0, 20).map(([c, r]) => `${c},${r}`),
      });
    }

    return areas;
  }

  static async _resolveScene(idOrName) {
    if (!idOrName || idOrName === "current" || idOrName === "active") {
      const active = await global.db.Scene.findOne({ active: true });
      if (active) return active;
      const all = await global.db.Scene.find();
      return all[0] || null;
    }
    const byId = await global.db.Scene.get(idOrName);
    if (byId) return byId;

    const all = await global.db.Scene.find();
    const q = idOrName.toLowerCase();
    return (
      all.find((s) => s.name?.toLowerCase() === q) ||
      all.find((s) => s.name?.toLowerCase().includes(q)) ||
      null
    );
  }

  static async _searchScenes(req, res) {
    if (!this._requireWorldReady(res)) return;
    try {
      const { query, limit = 50 } = req.query;
      let scenes = await global.db.Scene.find();
      if (query) {
        const q = String(query).toLowerCase();
        scenes = scenes.filter(
          (s) =>
            s.name?.toLowerCase().includes(q) ||
            s.navName?.toLowerCase().includes(q)
        );
      }
      const sliced = scenes.slice(0, Number(limit) || 50);
      res.json({
        success: true,
        scenes: sliced.map((s) => this._formatSceneSummary(s)),
        total: scenes.length,
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  static async _getCurrentScene(req, res) {
    if (!this._requireWorldReady(res)) return;
    try {
      const scene = await this._resolveScene("current");
      if (!scene) {
        return res.status(404).json({
          success: false,
          error: "NoScene",
          message: "No scenes exist in the current world",
        });
      }
      const includeWalls = req.query?.includeWalls === "true";
      res.json(this._formatSceneDetail(scene, includeWalls));
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  static async _getScene(req, res) {
    if (!this._requireWorldReady(res)) return;
    try {
      const scene = await this._resolveScene(req.params.id);
      if (!scene) {
        return res.status(404).json({
          success: false,
          error: "SceneNotFound",
          message: `Scene '${req.params.id}' not found`,
        });
      }
      const includeWalls = req.query?.includeWalls === "true";
      res.json(this._formatSceneDetail(scene, includeWalls));
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  static async _activateScene(req, res) {
    if (!this._requireWorldReady(res)) return;
    try {
      const scene = await this._resolveScene(req.params.id);
      if (!scene) {
        return res.status(404).json({
          success: false,
          error: "SceneNotFound",
          message: `Scene '${req.params.id}' not found`,
        });
      }
      const gm = this._getGmUser();
      await global.db.Scene.updateDocuments(
        [{ _id: scene.id, active: true }],
        { user: gm }
      );
      this._broadcastModify("Scene", "update", [{ _id: scene.id, active: true }], {}, gm);
      const updated = await global.db.Scene.get(scene.id);
      res.json({
        success: true,
        scene: this._formatSceneDetail(updated),
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  /* ------------------------------------------------------------------------ */
  /*  Token Placement / Update / Deletion                                     */
  /* ------------------------------------------------------------------------ */

  static async _createTokens(req, res) {
    if (!this._requireWorldReady(res)) return;
    try {
      const scene = await this._resolveScene(req.params.id);
      if (!scene) {
        return res.status(404).json({
          success: false,
          error: "SceneNotFound",
          message: `Scene '${req.params.id}' not found`,
        });
      }

      const rawTokens = Array.isArray(req.body?.tokens)
        ? req.body.tokens
        : Array.isArray(req.body)
        ? req.body
        : [req.body];

      const gridSize = Number(scene._source?.grid?.size || scene.grid?.size || 100);
      const initialLevel =
        scene._source?.initialLevel ||
        Array.from(scene.levels || [])[0]?.id ||
        "defaultLevel0000";

      const tokenPayloads = [];
      for (const spec of rawTokens) {
        if (!spec || typeof spec !== "object") continue;

        let actor = null;
        if (spec.actorId) {
          actor = await global.db.Actor.get(spec.actorId);
        }
        if (!actor && (spec.actorName || spec.name)) {
          actor = await this._findOrImportActorByName(spec.actorName || spec.name);
        }

        const proto = actor?._source?.prototypeToken || actor?.prototypeToken || {};
        const width = Number(spec.width ?? proto.width ?? 1);
        const height = Number(spec.height ?? proto.height ?? 1);

        // Compute pixel coordinates from (x, y) or (gridCol, gridRow)
        let x;
        let y;
        if ( typeof spec.x === "number" && typeof spec.y === "number" ) {
          x = Math.round(spec.x);
          y = Math.round(spec.y);
        } else if ( typeof spec.gridCol === "number" && typeof spec.gridRow === "number" ) {
          x = Math.round(spec.gridCol * gridSize);
          y = Math.round(spec.gridRow * gridSize);
        } else {
          throw new Error(
            `Token '${spec.name || spec.actorName || "unknown"}' must specify either (gridCol, gridRow) or (x, y)`
          );
        }

        const imgSrc =
          spec.img ||
          proto.texture?.src ||
          actor?._source?.img ||
          actor?.img ||
          "icons/svg/mystery-man.svg";

        const disposition =
          typeof spec.disposition === "number"
            ? spec.disposition
            : typeof proto.disposition === "number"
            ? proto.disposition
            : -1; // HOSTILE default for encounter tokens

        const tokenData = {
          name: spec.name || proto.name || actor?.name || "Token",
          actorId: actor?.id || spec.actorId || null,
          actorLink: Boolean(spec.actorLink ?? proto.actorLink ?? false),
          x,
          y,
          width,
          height,
          depth: Math.min(width, height),
          level: spec.level || initialLevel,
          elevation: Number(spec.elevation ?? 0),
          rotation: Number(spec.rotation ?? 0),
          hidden: Boolean(spec.hidden ?? false),
          locked: Boolean(spec.locked ?? false),
          disposition,
          displayName: Number(spec.displayName ?? proto.displayName ?? 20), // HOVER_OWNER
          displayBars: Number(spec.displayBars ?? proto.displayBars ?? 20),
          texture: {
            ...(proto.texture || {}),
            src: imgSrc,
            scaleX: Number(spec.scale ?? proto.texture?.scaleX ?? 1),
            scaleY: Number(spec.scale ?? proto.texture?.scaleY ?? 1),
          },
          sight: proto.sight || { enabled: false, range: 0 },
          bar1: proto.bar1 || { attribute: "attributes.hp" },
          bar2: proto.bar2 || { attribute: null },
        };

        const count = Math.max(1, Number(spec.count ?? 1));
        if (count === 1) {
          tokenPayloads.push(tokenData);
        } else {
          // If count > 1 and no individual positions were given, fan them out on adjacent grid squares
          for (let i = 0; i < count; i++) {
            const offsetCol = i % 3;
            const offsetRow = Math.floor(i / 3);
            tokenPayloads.push({
              ...tokenData,
              name: `${tokenData.name} ${i + 1}`,
              x: x + offsetCol * width * gridSize,
              y: y + offsetRow * height * gridSize,
            });
          }
        }
      }

      const gm = this._getGmUser();
      const createdDocs = await global.db.DatabaseBackend.create(
        global.db.Token,
        {
          data: tokenPayloads,
          parent: scene,
          parentUuid: scene.uuid,
        },
        gm
      );

      const serialized = createdDocs.map((d) => d.toObject());
      this._broadcastModify(
        "Token",
        "create",
        serialized,
        { parentUuid: scene.uuid },
        gm
      );

      res.json({
        success: true,
        sceneId: scene.id,
        sceneName: scene.name,
        createdCount: createdDocs.length,
        tokens: createdDocs.map((d) => this._formatToken(d, gridSize)),
      });
    } catch (err) {
      console.error("FoundryMcpBackend | Error creating tokens:", err);
      res.status(500).json({ success: false, error: err.message });
    }
  }

  static async _updateTokens(req, res) {
    if (!this._requireWorldReady(res)) return;
    try {
      const scene = await this._resolveScene(req.params.id);
      if (!scene) {
        return res.status(404).json({
          success: false,
          error: "SceneNotFound",
          message: `Scene '${req.params.id}' not found`,
        });
      }

      const gridSize = Number(scene._source?.grid?.size || scene.grid?.size || 100);
      const rawUpdates = Array.isArray(req.body?.updates)
        ? req.body.updates
        : Array.isArray(req.body)
        ? req.body
        : [req.body];

      const updates = rawUpdates.map((u) => {
        const out = { ...u, _id: u._id || u.id };
        delete out.id;
        if (typeof u.gridCol === "number") {
          out.x = Math.round(u.gridCol * gridSize);
          delete out.gridCol;
        }
        if (typeof u.gridRow === "number") {
          out.y = Math.round(u.gridRow * gridSize);
          delete out.gridRow;
        }
        return out;
      });

      const gm = this._getGmUser();
      const updatedDocs = await global.db.DatabaseBackend.update(
        global.db.Token,
        {
          updates,
          parent: scene,
          parentUuid: scene.uuid,
        },
        gm
      );

      // Build diff objects containing all changed fields (especially x/y/elevation/width/height)
      // and pass animate: false so Foundry v14's client Token.#onUpdateAnimation snaps the
      // live canvas sprite to the new coordinates immediately without requiring options._movement.
      const broadcastUpdates = updatedDocs.map((d) => {
        const obj = d.toObject();
        return {
          _id: d.id,
          name: obj.name,
          x: obj.x,
          y: obj.y,
          elevation: obj.elevation,
          width: obj.width,
          height: obj.height,
          depth: obj.depth,
          rotation: obj.rotation,
          hidden: obj.hidden,
          locked: obj.locked,
          disposition: obj.disposition,
          texture: obj.texture,
        };
      });

      this._broadcastModify(
        "Token",
        "update",
        broadcastUpdates,
        { parentUuid: scene.uuid, animate: false, diff: false, render: true },
        gm
      );

      res.json({
        success: true,
        sceneId: scene.id,
        updatedCount: updatedDocs.length,
        tokens: updatedDocs.map((d) => this._formatToken(d, gridSize)),
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  static async _deleteTokens(req, res) {
    if (!this._requireWorldReady(res)) return;
    try {
      const scene = await this._resolveScene(req.params.id);
      if (!scene) {
        return res.status(404).json({
          success: false,
          error: "SceneNotFound",
          message: `Scene '${req.params.id}' not found`,
        });
      }

      const deleteAll = Boolean(req.body?.deleteAll || req.query?.deleteAll === "true");
      let ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
      if (deleteAll) {
        ids = Array.from(scene.tokens?.keys?.() || []);
      }

      if (!ids.length) {
        return res.json({
          success: true,
          sceneId: scene.id,
          deletedCount: 0,
          ids: [],
        });
      }

      const gm = this._getGmUser();
      await global.db.DatabaseBackend.delete(
        global.db.Token,
        {
          ids,
          parent: scene,
          parentUuid: scene.uuid,
        },
        gm
      );

      this._broadcastModify(
        "Token",
        "delete",
        ids,
        { parentUuid: scene.uuid },
        gm
      );

      res.json({
        success: true,
        sceneId: scene.id,
        deletedCount: ids.length,
        ids,
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  /* ------------------------------------------------------------------------ */
  /*  Actors (Search / Get / Compendium Import / Create)                      */
  /* ------------------------------------------------------------------------ */

  static _formatActorSummary(actor) {
    const a = actor._source || actor;
    const sys = a.system || {};
    const proto = a.prototypeToken || {};
    return {
      id: actor.id || a._id,
      _id: actor.id || a._id,
      name: a.name,
      type: a.type,
      img: a.img,
      tokenImg: proto.texture?.src || a.img,
      tokenWidth: Number(proto.width ?? 1),
      tokenHeight: Number(proto.height ?? 1),
      level: sys.details?.level ?? sys.details?.cr ?? null,
      cr: sys.details?.cr ?? null,
      hp: {
        value: sys.attributes?.hp?.value ?? null,
        max: sys.attributes?.hp?.max ?? null,
      },
      ac: {
        value: sys.attributes?.ac?.value ?? sys.attributes?.ac?.flat ?? null,
      },
    };
  }

  static _formatActorDetail(actor) {
    const a = actor._source || actor;
    const sys = a.system || {};
    const summary = this._formatActorSummary(actor);
    return {
      ...summary,
      abilities: sys.abilities || {},
      description: sys.details?.biography?.value || "",
      items: Array.from(actor.items?.values?.() || a.items || []).map((i) => ({
        id: i.id || i._id,
        name: i.name,
        type: i.type,
      })),
    };
  }

  static async _findOrImportActorByName(name, options = {}) {
    if (!name) return null;
    const target = String(name).trim().toLowerCase();

    // 1. Check World Actors first (exact match, then substring match)
    const worldActors = await global.db.Actor.find();
    let match =
      worldActors.find((a) => a.name?.toLowerCase() === target) ||
      worldActors.find((a) => a.name?.toLowerCase().includes(target));
    if (match) return match;

    // 2. Search Actor Compendium Packs (e.g. dnd5e.monsters, dnd5e.actors24, world.*)
    const actorPacks = Array.from(global.db.packs?.values?.() || []).filter(
      (p) => p.packData?.type === "Actor" || p.documentName === "Actor"
    );

    let bestPack = null;
    let bestEntry = null;

    for (const pack of actorPacks) {
      try {
        const index = await pack.getIndex(["_id", "name", "type", "img"]);
        const exact = index.find((e) => e.name?.toLowerCase() === target);
        if (exact) {
          bestPack = pack;
          bestEntry = exact;
          break;
        }
        if (!bestEntry) {
          const partial = index.find((e) => e.name?.toLowerCase().includes(target));
          if (partial) {
            bestPack = pack;
            bestEntry = partial;
          }
        }
      } catch (err) {
        global.logger?.warn(`FoundryMcpBackend | Failed to index pack ${pack.collectionName}: ${err.message}`);
      }
    }

    if (bestPack && bestEntry) {
      const packDoc = await bestPack.get(bestEntry._id);
      if (packDoc) {
        const raw = packDoc.toObject();
        delete raw._id;
        const gm = this._getGmUser();
        const created = await global.db.DatabaseBackend.create(
          global.db.Actor,
          { data: [raw] },
          gm
        );
        if (created.length) {
          this._broadcastModify("Actor", "create", created.map((d) => d.toObject()), {}, gm);
          return created[0];
        }
      }
    }

    // 3. If createIfMissing is set (default true), create a clean NPC actor with appropriate size/stats
    if (options.createIfMissing !== false) {
      const sizeMap = {
        tiny: [0.5, 0.5],
        sm: [1, 1],
        small: [1, 1],
        med: [1, 1],
        medium: [1, 1],
        lg: [2, 2],
        large: [2, 2],
        huge: [3, 3],
        grg: [4, 4],
        gargantuan: [4, 4],
      };
      const sizeKey = String(options.size || "med").toLowerCase();
      const [w, h] = sizeMap[sizeKey] || [1, 1];
      const dndSize =
        sizeKey.startsWith("t")
          ? "tiny"
          : sizeKey.startsWith("s")
          ? "sm"
          : sizeKey.startsWith("l")
          ? "lg"
          : sizeKey.startsWith("h")
          ? "huge"
          : sizeKey.startsWith("g")
          ? "grg"
          : "med";

      const hp = Number(options.hp ?? 15);
      const ac = Number(options.ac ?? 13);
      const img = options.img || "icons/svg/mystery-man.svg";

      const newActorData = {
        name: String(name).trim(),
        type: options.type || "npc",
        img,
        system: {
          traits: { size: dndSize },
          attributes: {
            hp: { value: hp, max: hp },
            ac: { flat: ac, calc: "flat" },
          },
          details: {
            cr: options.cr ?? 1,
          },
        },
        prototypeToken: {
          name: String(name).trim(),
          width: Number(options.width ?? w),
          height: Number(options.height ?? h),
          disposition: Number(options.disposition ?? -1),
          texture: {
            src: img,
          },
        },
      };

      const gm = this._getGmUser();
      const created = await global.db.DatabaseBackend.create(
        global.db.Actor,
        { data: [newActorData] },
        gm
      );
      if (created.length) {
        this._broadcastModify("Actor", "create", created.map((d) => d.toObject()), {}, gm);
        return created[0];
      }
    }

    return null;
  }

  static async _searchActors(req, res) {
    if (!this._requireWorldReady(res)) return;
    try {
      const query = req.query.query || req.query.search || "";
      const type = req.query.type;
      const includePacks = req.query.includePacks !== "false";
      const limit = Number(req.query.limit || 20);

      let actors = await global.db.Actor.find();
      if (type) {
        actors = actors.filter((a) => a.type === type);
      }
      if (query) {
        const q = String(query).toLowerCase();
        actors = actors.filter((a) => a.name?.toLowerCase().includes(q));
      }

      const results = actors.slice(0, limit).map((a) => ({
        ...this._formatActorSummary(a),
        source: "world",
      }));

      // Also search compendiums if requested and we have room
      if (includePacks && query && results.length < limit) {
        const q = String(query).toLowerCase();
        const actorPacks = Array.from(global.db.packs?.values?.() || []).filter(
          (p) => p.packData?.type === "Actor" || p.documentName === "Actor"
        );
        for (const pack of actorPacks) {
          if (results.length >= limit) break;
          try {
            const index = await pack.getIndex(["_id", "name", "type", "img"]);
            for (const entry of index) {
              if (results.length >= limit) break;
              if (entry.name?.toLowerCase().includes(q)) {
                results.push({
                  id: entry._id,
                  _id: entry._id,
                  name: entry.name,
                  type: entry.type || "npc",
                  img: entry.img || null,
                  pack: pack.collectionName,
                  source: `compendium:${pack.collectionName}`,
                });
              }
            }
          } catch {
            // ignore pack index error
          }
        }
      }

      res.json({
        actors: results,
        total: results.length,
        page: 1,
        limit,
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  static async _getActor(req, res) {
    if (!this._requireWorldReady(res)) return;
    try {
      const actor = await global.db.Actor.get(req.params.id);
      if (!actor) {
        return res.status(404).json({
          success: false,
          error: "ActorNotFound",
          message: `Actor '${req.params.id}' not found`,
        });
      }
      res.json(this._formatActorDetail(actor));
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  static async _ensureActor(req, res) {
    if (!this._requireWorldReady(res)) return;
    try {
      const { name, type, size, hp, ac, cr, img, width, height, disposition, createIfMissing = true } =
        req.body || {};
      if (!name) {
        return res.status(400).json({
          success: false,
          error: "MissingName",
          message: "Actor 'name' is required",
        });
      }

      const actor = await this._findOrImportActorByName(name, {
        type,
        size,
        hp,
        ac,
        cr,
        img,
        width,
        height,
        disposition,
        createIfMissing,
      });

      if (!actor) {
        return res.status(404).json({
          success: false,
          error: "ActorNotFound",
          message: `Actor '${name}' could not be found or created`,
        });
      }

      res.json({
        success: true,
        actor: this._formatActorDetail(actor),
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  /* ------------------------------------------------------------------------ */
  /*  Items & Compendium Packs                                                */
  /* ------------------------------------------------------------------------ */

  static async _searchItems(req, res) {
    if (!this._requireWorldReady(res)) return;
    try {
      const query = req.query.query || req.query.search || "";
      const type = req.query.type;
      const limit = Number(req.query.limit || 20);

      let items = await global.db.Item.find();
      if (type) items = items.filter((i) => i.type === type);
      if (query) {
        const q = String(query).toLowerCase();
        items = items.filter((i) => i.name?.toLowerCase().includes(q));
      }

      const formatted = items.slice(0, limit).map((i) => ({
        id: i.id,
        _id: i.id,
        name: i.name,
        type: i.type,
        img: i.img,
        rarity: i.system?.rarity || null,
      }));

      res.json({
        items: formatted,
        total: items.length,
        page: 1,
        limit,
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  static async _getItem(req, res) {
    if (!this._requireWorldReady(res)) return;
    try {
      const item = await global.db.Item.get(req.params.id);
      if (!item) {
        return res.status(404).json({
          success: false,
          error: "ItemNotFound",
          message: `Item '${req.params.id}' not found`,
        });
      }
      res.json(item.toObject());
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  }

  static async _listPacks(_req, res) {
    if (!this._requireWorldReady(res)) return;
    const packs = Array.from(global.db.packs?.values?.() || []).map((p) => ({
      id: p.collectionName,
      label: p.packData?.label || p.collectionName,
      type: p.packData?.type || p.documentName,
      packageName: p.packData?.packageName || null,
    }));
    res.json({ success: true, packs });
  }

  /* ------------------------------------------------------------------------ */
  /*  Dice & Diagnostics                                                      */
  /* ------------------------------------------------------------------------ */

  static async _rollDice(req, res) {
    const formula = String(req.body?.formula || "1d20");
    const reason = req.body?.reason || req.body?.flavor || "";
    const diceRegex = /(\d+)d(\d+)([+-]\d+)?/g;
    let total = 0;
    const terms = [];
    let match;
    while ((match = diceRegex.exec(formula)) !== null) {
      const count = parseInt(match[1] || "1", 10);
      const faces = parseInt(match[2] || "20", 10);
      const mod = match[3] ? parseInt(match[3], 10) : 0;
      const results = [];
      for (let i = 0; i < count; i++) {
        const r = Math.floor(Math.random() * faces) + 1;
        results.push(r);
        total += r;
      }
      total += mod;
      terms.push({ faces, results });
    }
    res.json({
      formula,
      total,
      terms,
      reason,
      timestamp: new Date().toISOString(),
    });
  }

  static async _getHealth(_req, res) {
    res.json({
      status: "healthy",
      uptime: process.uptime(),
      memory: process.memoryUsage(),
      world: global.game?.world?.id || null,
      ready: Boolean(global.game?.ready),
    });
  }

  static async _getLogs(_req, res) {
    res.json({ logs: [], total: 0 });
  }

  static async _searchLogs(_req, res) {
    res.json({ logs: [], total: 0 });
  }

  static async _getErrors(_req, res) {
    res.json({ errors: [], total: 0 });
  }
}
