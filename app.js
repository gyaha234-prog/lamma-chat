
// لَمّة LAMMA — HTML + CSS + JavaScript + Firebase
// بدون خادم Node.js

const $ = (id) => document.getElementById(id);

const demo = ["apiKey", "authDomain", "projectId", "appId"].some(
  (key) =>
    typeof firebaseConfig[key] !== "string" ||
    !firebaseConfig[key].trim() ||
    firebaseConfig[key].includes("YOUR_"),
);

const appKey = "lamma:v2:";

const reactions = ["👍", "❤️", "😂", "😮", "😢", "😡"];

const emojis = [
  "😀", "😃", "😄", "😁", "😆", "😂", "🤣", "😊",
  "🙂", "😉", "😍", "🥰", "😘", "😎", "🤩", "🥳",
  "😅", "😇", "🤔", "😮", "😴", "😭", "😢", "😡",
  "🤯", "🙈", "🤍", "❤️", "🩷", "💜", "💙", "💚",
  "💛", "🔥", "✨", "💯", "👍", "👎", "🙌", "👏",
  "🤝", "🙏", "💪", "👋", "✌️", "🎉", "🎂", "🎁",
  "🌹", "🌙", "☀️", "⭐", "🐱", "🐶", "☕", "🍕",
  "🍫", "🎵", "⚽", "💬", "🫶", "🤍", "👀",
];

const themes = [
  ["midnight", "ليلي"],
  ["ocean", "المحيط"],
  ["rose", "وردي"],
  ["forest", "الغابة"],
  ["sunset", "الغروب"],
  ["stars", "النجوم"],
];

let me = null;
let people = [];
let blockedIds = new Set();
let myProfileData = {};

let currentRoom = {
  key: "public",
  title: "الغرفة العامة",
  peer: null,
};

let latestMessages = [];

let unsubscribeMessages = null;
let unsubscribePeople = null;
let unsubscribeTotoPrivate = null;

let publicRoomMessages = [];
let privateTotoMessages = [];

// عنوان Cloudflare Worker الخاص بتوتو
const TOTO_WORKER_URL = "https://lamma-toto.gyaha234.workers.dev/";

let firebase = null;
let roomGeneration = 0;

let ready = false;
let sending = false;
let reactionBusy = false;
let deletingMessage = false;
let openReaction = null;

let memoryStore = {};

const chat = $("chat");
const login = $("login");
const messages = $("messages");
const messageInput = $("messageInput");

// ===============================
// التخزين المحلي
// ===============================

function read(key, fallback) {
  try {
    const item = localStorage.getItem(appKey + key);

    if (item !== null) {
      return JSON.parse(item);
    }
  } catch {}

  return memoryStore[key] ?? fallback;
}

function write(key, value) {
  memoryStore[key] = value;

  try {
    localStorage.setItem(appKey + key, JSON.stringify(value));
  } catch {}
}

function makeId() {
  return (
    globalThis.crypto?.randomUUID?.() ||
    Date.now().toString(36) + Math.random().toString(36).slice(2)
  );
}

function demoIdentity(name) {
  const key = "lamma-demo-user:" + name;

  try {
    let id = sessionStorage.getItem(key);

    if (!id) {
      id = makeId();
      sessionStorage.setItem(key, id);
    }

    return id;
  } catch {
    return makeId();
  }
}

// ===============================
// الحالة العامة
// ===============================

function setStatus(label, online = false) {
  $("status").textContent = label;
  $("status").classList.toggle("online", online);
}

function setError(text = "") {
  $("chatError").textContent = text;
}

function updateSend() {
  $("sendButton").disabled =
    !ready || sending || deletingMessage || !messageInput.value.trim();
}

function pairId(a, b) {
  return [a, b].sort().join("~");
}

function profileFor(id) {
  return people.find((p) => p.uid === id);
}

function explain(error) {
  const map = {
    "permission-denied":
      "مفيش صلاحية. اتأكد إنك نشرت قواعد Firestore الجديدة.",

    "auth/operation-not-allowed":
      "فعّل طريقة التسجيل المطلوبة من Firebase Authentication.",

    "auth/unauthorized-domain":
      "ضيف دومين الموقع ضمن Authorized domains في Firebase.",

    "auth/popup-blocked":
      "اسمح بفتح نافذة Google في المتصفح وحاول تاني.",

    "auth/popup-closed-by-user":
      "تم إغلاق نافذة تسجيل الدخول.",

    "auth/network-request-failed":
      "اتأكد من اتصال الإنترنت.",

    "auth/invalid-api-key":
      "راجع إعدادات firebase-config.js.",

    "auth/invalid-email":
      "اكتب بريدًا إلكترونيًا صحيحًا.",

    "auth/invalid-credential":
      "البريد أو كلمة المرور غير صحيحين.",

    "auth/user-not-found":
      "تعذر الدخول. راجع البريد وكلمة المرور.",

    "auth/wrong-password":
      "تعذر الدخول. راجع البريد وكلمة المرور.",

    "auth/email-already-in-use":
      "البريد مستخدم بالفعل.",

    "auth/weak-password":
      "اختر كلمة مرور أقوى.",

    "auth/password-does-not-meet-requirements":
      "كلمة المرور لا توافق شروط Firebase.",

    "auth/too-many-requests":
      "محاولات كتير. انتظر شوية وحاول تاني.",

    "auth/account-exists-with-different-credential":
      "الحساب موجود بطريقة دخول مختلفة.",

    "auth/user-disabled":
      "الحساب موقوف.",
  };

  return map[error?.code] || error?.message ||
    "تعذر الاتصال أو تنفيذ العملية. حاول تاني.";
}

function closePanels() {
  $("emojiPanel").hidden = true;

  $("emojiButton").setAttribute("aria-expanded", "false");

  $("themeMenu").hidden = true;

  $("themeButton").setAttribute("aria-expanded", "false");

  openReaction = null;
}

// ===============================
// Firebase
// ===============================

async function setupFirebase() {
  if (firebase) return firebase;

  const base = "https://www.gstatic.com/firebasejs/13.5.1/";

  const appModule = await import(base + "firebase-app.js");

  const authModule = await import(base + "firebase-auth.js");

  const dbModule = await import(base + "firebase-firestore.js");

  const app = appModule.initializeApp(firebaseConfig);

  firebase = {
    ...authModule,
    ...dbModule,
    auth: authModule.getAuth(app),
    db: dbModule.getFirestore(app),
  };

  try {
    await firebase.setPersistence(
      firebase.auth,
      firebase.browserLocalPersistence,
    );

    await firebase.auth.authStateReady();

    return firebase;
  } catch (error) {
    firebase = null;
    throw error;
  }
}

// ===============================
// تسجيل الدخول
// ===============================

function disableLogin(state) {
  for (const id of [
    "loginButton",
    "googleButton",
    "emailToggle",
    "emailSubmit",
    "emailSignInTab",
    "emailSignUpTab",
    "resetPassword",
    "checkVerification",
    "resendVerification",
    "cancelVerification",
  ]) {
    $(id).disabled = state;
  }
}

function authMessage(text = "", error = false) {
  $("loginError").textContent = error ? text : "";
  $("authNotice").textContent = error ? "" : text;
}

function requireFirebase() {
  if (!demo) {
    if (location.protocol === "file:") {
      authMessage(
        "شغّل الموقع على Live Server أو GitHub Pages، وليس file://.",
        true,
      );

      return false;
    }

    return true;
  }

  authMessage(
    "Firebase غير مربوط. أضف بيانات مشروعك في firebase-config.js.",
    true,
  );

  return false;
}

function cleanName(name) {
  return (
    (typeof name === "string" ? name.trim().slice(0, 40) : "") ||
    "عضو لمة"
  );
}

function clearPasswords() {
  $("emailPassword").value = "";
  $("confirmPassword").value = "";
}

let emailMode = "signin";
let pendingEmailUser = null;

function showEmailMode(mode) {
  emailMode = mode;

  const signup = mode === "signup";

  $("emailSignInTab").classList.toggle("active", !signup);

  $("emailSignUpTab").classList.toggle("active", signup);

  $("emailSignInTab").setAttribute("aria-pressed", String(!signup));

  $("emailSignUpTab").setAttribute("aria-pressed", String(signup));

  $("registerName").hidden = !signup;
  $("emailName").required = signup;

  $("confirmPasswordField").hidden = !signup;
  $("confirmPassword").required = signup;

  $("emailPassword").minLength = signup ? 8 : 1;

  $("emailPassword").autocomplete = signup
    ? "new-password"
    : "current-password";

  $("emailSubmit").textContent = signup ? "إنشاء حساب" : "دخول بالبريد";

  $("resetPassword").hidden = signup;

  clearPasswords();
}

function showVerification(user) {
  pendingEmailUser = user;

  $("verifyPanel").hidden = false;
  $("emailPanel").hidden = true;

  $("emailToggle").setAttribute("aria-expanded", "false");

  clearPasswords();
}

function hideVerification() {
  pendingEmailUser = null;
  $("verifyPanel").hidden = true;
}

async function verifiedEntry(user) {
  await firebase.reload(user);

  if (!user.emailVerified) {
    showVerification(user);

    authMessage("أكد بريدك الإلكتروني أولًا قبل دخول الدردشة.", true);

    return false;
  }

  await firebase.getIdToken(user, true);

  hideVerification();

  await enter({
    uid: user.uid,
    name: cleanName(user.displayName),
  });

  return true;
}

// ===============================
// الدخول بالاسم
// ===============================

$("loginForm").onsubmit = async (event) => {
  event.preventDefault();

  const name = $("username").value.trim();

  if (!name || name.length > 40) return;

  if (!demo && !requireFirebase()) return;

  disableLogin(true);
  authMessage();
  hideVerification();

  try {
    if (demo) {
      const uid = demoIdentity(name);

      await enter({ uid, name });
    } else {
      await setupFirebase();

      if (
        firebase.auth.currentUser &&
        !firebase.auth.currentUser.isAnonymous
      ) {
        await firebase.signOut(firebase.auth);
      }

      const user =
        firebase.auth.currentUser ||
        (await firebase.signInAnonymously(firebase.auth)).user;

      await enter({
        uid: user.uid,
        name,
      });
    }
  } catch (error) {
    console.error(error);
    $("loginError").textContent = explain(error);
  } finally {
    disableLogin(false);
  }
};

// ===============================
// Google
// ===============================

$("googleButton").onclick = async () => {
  if (!requireFirebase()) return;

  disableLogin(true);
  authMessage();
  hideVerification();
  clearPasswords();

  try {
    await setupFirebase();

    const provider = new firebase.GoogleAuthProvider();

    provider.setCustomParameters({
      prompt: "select_account",
    });

    const { user } = await firebase.signInWithPopup(
      firebase.auth,
      provider,
    );

    await verifiedEntry(user);
  } catch (error) {
    console.error(error);
    authMessage(explain(error), true);
  } finally {
    disableLogin(false);
  }
};

// ===============================
// البريد الإلكتروني
// ===============================

$("emailToggle").onclick = () => {
  if (!requireFirebase()) return;

  const open = $("emailPanel").hidden;

  $("emailPanel").hidden = !open;

  $("emailToggle").setAttribute("aria-expanded", String(open));

  if (open) {
    showEmailMode("signin");
    authMessage();
    $("emailAddress").focus();
  }
};

$("emailSignInTab").onclick = () => {
  showEmailMode("signin");
  authMessage();
};

$("emailSignUpTab").onclick = () => {
  showEmailMode("signup");
  authMessage();
};

$("emailForm").onsubmit = async (event) => {
  event.preventDefault();

  if (!requireFirebase()) return;

  const email = $("emailAddress").value.trim();
  const password = $("emailPassword").value;
  const signup = emailMode === "signup";
  const name = $("emailName").value.trim();

  if (!email || !$("emailAddress").checkValidity() || !password) {
    authMessage("اكتب البريد وكلمة المرور.", true);
    return;
  }

  if (
    signup &&
    (!name ||
      name.length > 40 ||
      password.length < 8 ||
      password !== $("confirmPassword").value)
  ) {
    authMessage(
      "اكتب اسمك واستخدم كلمة مرور 8 أحرف على الأقل وتأكد من تطابقها.",
      true,
    );

    return;
  }

  disableLogin(true);
  authMessage();
  hideVerification();

  try {
    await setupFirebase();

    if (signup) {
      const { user } = await firebase.createUserWithEmailAndPassword(
        firebase.auth,
        email,
        password,
      );

      await firebase.updateProfile(user, {
        displayName: cleanName(name),
      });

      showVerification(user);

      await firebase.sendEmailVerification(user);

      authMessage("تم إنشاء حسابك وإرسال رابط التأكيد إلى بريدك.");
    } else {
      const { user } = await firebase.signInWithEmailAndPassword(
        firebase.auth,
        email,
        password,
      );

      await verifiedEntry(user);
    }
  } catch (error) {
    console.error(error);
    authMessage(explain(error), true);
  } finally {
    clearPasswords();
    disableLogin(false);
  }
};

// ===============================
// استعادة كلمة المرور
// ===============================

$("resetPassword").onclick = async () => {
  if (!requireFirebase()) return;

  const email = $("emailAddress").value.trim();

  if (!email || !$("emailAddress").checkValidity()) {
    authMessage("اكتب بريدك الإلكتروني أولًا.", true);
    return;
  }

  disableLogin(true);
  authMessage();

  try {
    await setupFirebase();

    await firebase.sendPasswordResetEmail(firebase.auth, email);

    authMessage(
      "لو البريد مرتبط بحساب، هيوصلك رابط استعادة كلمة المرور.",
    );
  } catch (error) {
    authMessage(
      error?.code === "auth/user-not-found"
        ? "لو البريد مرتبط بحساب، هيوصلك رابط استعادة كلمة المرور."
        : explain(error),
      error?.code !== "auth/user-not-found",
    );
  } finally {
    disableLogin(false);
  }
};

// ===============================
// تأكيد البريد
// ===============================

$("checkVerification").onclick = async () => {
  if (
    !pendingEmailUser ||
    !firebase ||
    firebase.auth.currentUser?.uid !== pendingEmailUser.uid
  )
    return;

  disableLogin(true);
  authMessage();

  try {
    await verifiedEntry(pendingEmailUser);
  } catch (error) {
    authMessage(explain(error), true);
  } finally {
    disableLogin(false);
  }
};

$("resendVerification").onclick = async () => {
  if (
    !pendingEmailUser ||
    !firebase ||
    firebase.auth.currentUser?.uid !== pendingEmailUser.uid
  )
    return;

  disableLogin(true);
  authMessage();

  try {
    await firebase.reload(pendingEmailUser);

    if (pendingEmailUser.emailVerified) {
      await verifiedEntry(pendingEmailUser);
      return;
    }

    await firebase.sendEmailVerification(pendingEmailUser);

    authMessage(
      "تم إرسال رابط التأكيد مرة تانية. راجع البريد المزعج.",
    );
  } catch (error) {
    authMessage(explain(error), true);
  } finally {
    disableLogin(false);
  }
};

$("cancelVerification").onclick = async () => {
  disableLogin(true);

  try {
    if (firebase?.auth.currentUser) {
      await firebase.signOut(firebase.auth);
    }

    hideVerification();
    authMessage();
  } catch (error) {
    authMessage(explain(error), true);
  } finally {
    disableLogin(false);
  }
};

// ===============================
// دخول الغرفة
// ===============================

async function enter(profile) {
  if (demo) {
    const directory = read("people", {});

    directory[profile.uid] = profile;

    write("people", directory);
  } else {
    await firebase.setDoc(
      firebase.doc(firebase.db, "profiles", profile.uid),
      {
        name: profile.name,
      },
      {
        merge: true,
      },
    );
  }

  me = profile;
  myProfileData = { name: profile.name };

  if (!demo) {
    try {
      const snap = await firebase.getDoc(
        firebase.doc(firebase.db, "profiles", profile.uid),
      );

      if (snap.exists()) {
        myProfileData = { ...snap.data() };
      }
    } catch (error) {
      console.warn("تعذر تحميل إعدادات الحساب", error);
    }
  }

  await loadBlockedUsers();

  if (!demo && firebase?.auth.currentUser?.isAnonymous) {
    write("guestName:" + profile.uid, profile.name);
  }

  hideVerification();
  clearPasswords();
  authMessage();

  $("emailPanel").hidden = true;

  $("emailToggle").setAttribute("aria-expanded", "false");

  $("myName").textContent = me.name;

  $("myAvatar").textContent = Array.from(me.name)[0] || "ل";

  login.hidden = true;
  chat.hidden = false;

  chat.classList.remove("show-conversation");

  $("peopleSearch").value = "";

  watchPeople();

  await openRoom();
}

// ===============================
// قائمة الأعضاء
// ===============================

function watchPeople() {
  if (unsubscribePeople) {
    unsubscribePeople();
  }

  if (demo) {
    people = Object.values(read("people", {}));
    renderPeople();
    return;
  }

  const query = firebase.query(
    firebase.collection(firebase.db, "profiles"),
    firebase.limit(100),
  );

  unsubscribePeople = firebase.onSnapshot(
    query,
    (snap) => {
      people = snap.docs.map((d) => ({
        uid: d.id,
        name: d.data().name,
        hidden: d.data().hidden === true,
      }));

      renderPeople();

      if (me && latestMessages.length) {
        renderMessages();
      }
    },
    (error) => {
      console.error(error);
      setError(explain(error));
    },
  );
}

function renderPeople() {
  const list = $("peopleList");

  const term = $("peopleSearch").value.trim().toLowerCase();

  list.replaceChildren();

  const matches = people
    .filter(
      (p) =>
        me &&
        p.uid !== me.uid &&
        !p.hidden &&
        !blockedIds.has(p.uid) &&
        (p.name || "").toLowerCase().includes(term),
    )
    .sort((a, b) => (a.name || "").localeCompare(b.name || "", "ar"));

  if (!matches.length) {
    const empty = document.createElement("p");

    empty.className = "empty-side";

    empty.textContent = term
      ? "مفيش حد بالاسم ده."
      : "لما حد تاني يسجل دخول، هتلاقي اسمه هنا.";

    list.append(empty);
  }

  for (const person of matches) {
    const button = document.createElement("button");

    button.type = "button";

    button.className =
      "person-button" +
      (currentRoom.peer?.uid === person.uid ? " selected" : "");

    const avatar = document.createElement("div");

    avatar.className = "person-avatar";

    avatar.textContent = Array.from(person.name || "؟")[0] || "؟";

    const info = document.createElement("span");

    info.className = "person-info";

    const name = document.createElement("b");

    name.textContent = person.name || "عضو";

    const small = document.createElement("small");

    small.textContent = "محادثة خاصة";

    info.append(name, small);

    button.append(avatar, info);

    button.onclick = () => openRoom(person);

    list.append(button);
  }

  $("publicRoom").classList.toggle("selected", !currentRoom.peer);
}

$("peopleSearch").oninput = renderPeople;

$("publicRoom").onclick = () => openRoom();

$("mobileBack").onclick = () => {
  chat.classList.remove("show-conversation");
  closePanels();
};

// ===============================
// المجموعات
// ===============================

function roomCollection(room) {
  return room.peer
    ? firebase.collection(
        firebase.db,
        "privateChats",
        room.key,
        "messages",
      )
    : firebase.collection(firebase.db, "messages");
}

function demoMessages(room) {
  const saved = read("messages:" + room.key, null);

  if (Array.isArray(saved)) {
    return saved;
  }

  if (!room.peer) {
    try {
      const old = JSON.parse(
        localStorage.getItem("chat-masr-messages") || "[]",
      );

      return old.map((m, i) => ({
        ...m,
        id: "old-" + i,
      }));
    } catch {}
  }

  return [];
}

// ===============================
// فتح المحادثة
// ===============================

async function openRoom(peer = null) {
  if (!me || peer?.uid === me.uid) return;

  const generation = ++roomGeneration;

  if (unsubscribeMessages) {
    unsubscribeMessages();
  }

  unsubscribeMessages = null;

  if (unsubscribeTotoPrivate) {
    unsubscribeTotoPrivate();
  }

  unsubscribeTotoPrivate = null;

  closePanels();
  setError();

  currentRoom = peer
    ? {
        key: pairId(me.uid, peer.uid),
        title: peer.name,
        peer,
      }
    : {
        key: "public",
        title: "الغرفة العامة",
        peer: null,
      };

  const room = currentRoom;

  publicRoomMessages = [];
  privateTotoMessages = [];

  $("totoControls").hidden = !!peer;

  $("blockUserButton").hidden = !peer;

  $("blockUserButton").textContent =
    peer && blockedIds.has(peer.uid) ? "✓ فك الحظر" : "⊘ حظر العضو";

  $("roomTitle").textContent = room.title;

  $("roomSubtitle").textContent = peer
    ? "🔒 محادثة بينك وبينه"
    : "الرسائل مرئية لجميع الأعضاء";

  $("roomAvatar").hidden = !peer;
  $("roomImage").hidden = true;

  if (peer) {
    $("roomAvatar").textContent = Array.from(peer.name || "؟")[0] || "؟";
  }

  messageInput.value = "";

  ready = false;
  updateSend();

  latestMessages = [];

  messages.replaceChildren();

  renderPeople();
  applyTheme();

  chat.classList.add("show-conversation");

  showEmpty("جاري تحميل الرسائل...");

  if (demo) {
    setStatus("تجربة محلية");

    latestMessages = demoMessages(room).slice(-100);

    ready = true;

    renderMessages();
    updateSend();

    return;
  }

  setStatus("جاري الاتصال...");

  try {
    if (peer) {
      await firebase.setDoc(
        firebase.doc(firebase.db, "privateChats", room.key),
        {
          members: [me.uid, peer.uid].sort(),
        },
        {
          merge: true,
        },
      );
    }

    if (generation !== roomGeneration || !me) {
      return;
    }

    const query = firebase.query(
      roomCollection(room),
      firebase.orderBy("createdAt", "desc"),
      firebase.limit(100),
    );

    unsubscribeMessages = firebase.onSnapshot(
      query,
      {
        includeMetadataChanges: true,
      },
      (snapshot) => {
        if (generation !== roomGeneration || !me) {
          return;
        }

        publicRoomMessages = snapshot.docs
          .map((d) => ({
            id: d.id,
            ...d.data({
              serverTimestamps: "estimate",
            }),
          }))
          .reverse();

        latestMessages = room.peer
          ? publicRoomMessages
          : [...publicRoomMessages, ...privateTotoMessages].sort(
              (a, b) => {
                const at =
                  a.createdAt?.toMillis?.() ??
                  new Date(a.createdAt || 0).getTime();

                const bt =
                  b.createdAt?.toMillis?.() ??
                  new Date(b.createdAt || 0).getTime();

                return at - bt;
              },
            );

        ready = !snapshot.metadata.fromCache;

        setStatus(
          ready ? "متصل" : "في انتظار الاتصال",
          ready,
        );

        renderMessages();
        updateSend();
      },
      (error) => {
        if (generation !== roomGeneration) return;

        console.error(error);

        ready = false;
        updateSend();

        setStatus("تعذر الاتصال");
        setError(explain(error));
      },
    );

    // الردود الخاصة من توتو لا يستطيع قراءتها إلا صاحب الحساب.
    if (!peer) {
      const privateTotoQuery = firebase.query(
        firebase.collection(
          firebase.db,
          "totoPrivateReplies",
          me.uid,
          "messages",
        ),
        firebase.orderBy("createdAt", "desc"),
        firebase.limit(50),
      );

      unsubscribeTotoPrivate = firebase.onSnapshot(
        privateTotoQuery,
        (snapshot) => {
          if (generation !== roomGeneration || currentRoom.peer) {
            return;
          }

          privateTotoMessages = snapshot.docs
            .map((d) => ({
              id: "toto-private-" + d.id,
              ...d.data({
                serverTimestamps: "estimate",
              }),
              isTotoPrivate: true,
            }))
            .reverse();

          latestMessages = [
            ...publicRoomMessages,
            ...privateTotoMessages,
          ].sort((a, b) => {
            const at =
              a.createdAt?.toMillis?.() ??
              new Date(a.createdAt || 0).getTime();

            const bt =
              b.createdAt?.toMillis?.() ??
              new Date(b.createdAt || 0).getTime();

            return at - bt;
          });

          renderMessages();
        },
        (error) => {
          console.warn("Toto private replies listener:", error);
        },
      );
    }
  } catch (error) {
    if (generation !== roomGeneration) return;

    console.error(error);

    ready = false;
    updateSend();

    setStatus("تعذر الاتصال");
    setError(explain(error));
  }
}

// ===============================
// رسالة فارغة
// ===============================

function showEmpty(label) {
  messages.replaceChildren();

  const empty = document.createElement("div");
  empty.className = "empty";

  const p = document.createElement("p");
  p.textContent = label;

  empty.append(p);
  messages.append(empty);
}

// ===============================
// عرض الرسائل
// ===============================

function renderMessages() {
  // لا نغير latestMessages نفسها عند إخفاء رسائل المحظورين.
  const visibleMessages = latestMessages.filter(
    (item) => !blockedIds.has(item.uid),
  );

  const nearBottom =
    messages.scrollHeight - messages.scrollTop - messages.clientHeight < 90;

  const previousScroll = messages.scrollTop;

  messages.replaceChildren();

  if (!visibleMessages.length) {
    showEmpty("مفيش رسائل لسه. ابدأ الكلام بإيموجي أو رسالة!");
    return;
  }

  for (const item of visibleMessages) {
    const mine = item.uid === me.uid;

    const card = document.createElement("article");

    card.className =
      "message" +
      (mine ? " mine" : "") +
      (item.uid === "toto" ? " toto-message" : "");

    // بيانات المرسل والوقت
    const meta = document.createElement("div");

    meta.className = "message-meta";

    const sender = document.createElement("button");

    sender.type = "button";

    sender.textContent =
      (item.name || "عضو") + (mine ? " (أنت)" : "");

    if (!mine && profileFor(item.uid)) {
      sender.title = "فتح محادثة خاصة";

      sender.onclick = () => openRoom(profileFor(item.uid));
    } else {
      sender.disabled = true;
    }

    const time = document.createElement("time");

    const date =
      item.createdAt?.toDate?.() ||
      new Date(item.createdAt || Date.now());

    time.textContent = Number.isNaN(+date)
      ? ""
      : date.toLocaleTimeString("ar-EG", {
          hour: "numeric",
          minute: "2-digit",
        });

    meta.append(sender, time);

    // نص الرسالة
    const bubble = document.createElement("div");

    bubble.className = "bubble";
    bubble.dir = "auto";
    bubble.textContent = item.text || "";

    // أزرار الرسالة
    const actions = document.createElement("div");

    actions.className = "message-actions";

    // زر التفاعل
    const pickerButton = document.createElement("button");

    pickerButton.type = "button";

    pickerButton.className = "reaction-picker-button";

    pickerButton.textContent = "☺ +";

    pickerButton.setAttribute("aria-label", "إضافة تفاعل");

    pickerButton.onclick = () => {
      openReaction = openReaction === item.id ? null : item.id;
      renderMessages();
    };

    actions.append(pickerButton);

    // زر الحذف يظهر لصاحب الرسالة فقط
    if (mine) {
      const deleteButton = document.createElement("button");

      deleteButton.type = "button";

      deleteButton.className = "delete-message-button";

      deleteButton.textContent = "🗑️";

      deleteButton.title = "حذف رسالتي";

      deleteButton.setAttribute("aria-label", "حذف الرسالة");

      deleteButton.disabled = deletingMessage;

      deleteButton.onclick = () => deleteMessage(item);

      actions.append(deleteButton);
    }

    // عرض التفاعلات
    const votes = item.reactions || {};

    for (const emoji of reactions) {
      const count = Object.values(votes).filter(
        (value) => value === emoji,
      ).length;

      if (!count) continue;

      const counter = document.createElement("button");

      counter.type = "button";

      counter.className =
        "reaction-counter" +
        (votes[me.uid] === emoji ? " selected" : "");

      counter.textContent = emoji + " " + count;

      counter.setAttribute(
        "aria-label",
        "تفاعل " + emoji + " " + count + "، اضغط للتغيير",
      );

      counter.onclick = () => reactTo(item, emoji);

      actions.append(counter);
    }

    if (item.isTotoPrivate) {
      card.append(meta, bubble);
    } else {
      card.append(meta, bubble, actions);
    }

    // قائمة الإيموجي
    if (openReaction === item.id && !item.isTotoPrivate) {
      const picker = document.createElement("div");

      picker.className = "reactions-pop";

      for (const emoji of reactions) {
        const b = document.createElement("button");

        b.type = "button";
        b.textContent = emoji;

        b.onclick = () => reactTo(item, emoji);

        picker.append(b);
      }

      card.append(picker);
    }

    messages.append(card);
  }

  messages.scrollTop = nearBottom
    ? messages.scrollHeight
    : previousScroll;
}

// ===============================
// حذف الرسائل
// ===============================

async function deleteMessage(item) {
  if (!me || !item || deletingMessage) return;

  if (item.uid !== me.uid) {
    setError("مينفعش تحذف رسالة شخص تاني.");
    return;
  }

  const confirmed = confirm(
    "هل أنت متأكد إنك عايز تحذف الرسالة دي؟\n\n" +
      "لن تظهر الرسالة بعد حذفها.",
  );

  if (!confirmed) return;

  const room = currentRoom;
  const generation = roomGeneration;

  deletingMessage = true;

  updateSend();
  setError();

  renderMessages();

  try {
    if (demo) {
      const list = demoMessages(room);

      const updated = list.filter(
        (message) => message.id !== item.id,
      );

      write("messages:" + room.key, updated);

      if (generation === roomGeneration) {
        latestMessages = updated.slice(-100);

        renderMessages();

        setError("تم حذف رسالتك بنجاح.");
      }
    } else {
      const path = firebase.doc(roomCollection(room), item.id);

      await firebase.deleteDoc(path);

      if (generation === roomGeneration) {
        setError("تم حذف رسالتك بنجاح.");
      }
    }
  } catch (error) {
    console.error("Delete message error:", error);

    if (generation === roomGeneration) {
      setError("لم يتم حذف الرسالة. " + explain(error));
    }
  } finally {
    deletingMessage = false;

    updateSend();

    if (generation === roomGeneration) {
      renderMessages();
    }
  }
}

// ===============================
// توتو — المساعد الذكي
// ===============================

messageInput.oninput = updateSend;

function isTotoCall(text) {
  return /^\s*يا\s+توتو(?:[\s،,:!؟]|$)/i.test(text);
}

async function askTotoIfCalled(userText) {
  // توتو لا يعمل إلا في العام وعند مناداته صراحة.
  if (!me || currentRoom.peer || !isTotoCall(userText)) {
    return;
  }

  if (demo) {
    setError(
      "توتو يحتاج الاتصال بقاعدة Firebase وتشغيل Worker أولاً.",
    );
    return;
  }

  const user = firebase?.auth?.currentUser;

  if (!user) {
    setError("لازم تكون مسجل الدخول علشان تستخدم توتو.");
    return;
  }

  const visibility =
    $("totoReplyVisibility").value === "private"
      ? "private"
      : "public";

  try {
    const idToken = await firebase.getIdToken(user);

    const response = await fetch(TOTO_WORKER_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + idToken,
      },
      body: JSON.stringify({
        message: userText.slice(0, 500),
        visibility,
      }),
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(
        result.error || "تعذر الحصول على رد توتو.",
      );
    }
  } catch (error) {
    console.error("Toto request failed:", error);

    setError(
      error.message || "تعذر الاتصال بتوتو. راجع إعدادات Worker.",
    );
  }
}

// ===============================
// إرسال الرسائل
// ===============================

$("messageForm").onsubmit = async (event) => {
  event.preventDefault();

  const text = messageInput.value.trim();

  if (
    !me ||
    !ready ||
    sending ||
    deletingMessage ||
    !text ||
    text.length > 500
  ) {
    return;
  }

  const room = currentRoom;
  const generation = roomGeneration;

  const data = {
    uid: me.uid,
    name: me.name,
    text,
  };

  sending = true;

  setError();

  messageInput.value = "";

  updateSend();
  closePanels();

  try {
    if (demo) {
      const list = demoMessages(room);

      list.push({
        ...data,
        id: makeId(),
        createdAt: Date.now(),
      });

      write("messages:" + room.key, list.slice(-100));

      if (generation === roomGeneration) {
        latestMessages = list.slice(-100);
        renderMessages();
      }
    } else {
      await firebase.addDoc(roomCollection(room), {
        ...data,
        createdAt: firebase.serverTimestamp(),
      });

      if (!room.peer && isTotoCall(text)) {
        // نرسل طلب توتو بعد حفظ رسالة المستخدم في الغرفة العامة.
        // لا ننتظر الرد حتى لا يتوقف إرسال الرسائل العادية.
        askTotoIfCalled(text);
      }
    }
  } catch (error) {
    if (generation === roomGeneration && me) {
      if (!messageInput.value) {
        messageInput.value = text;
      }

      setError("الرسالة لم تُرسل. " + explain(error));
    }

    console.error(error);
  } finally {
    sending = false;

    updateSend();

    if (generation === roomGeneration) {
      messageInput.focus();
    }
  }
};

// ===============================
// التفاعلات
// ===============================

async function reactTo(item, emoji) {
  if (
    !me ||
    !ready ||
    reactionBusy ||
    item.isTotoPrivate
  ) {
    return;
  }

  const room = currentRoom;
  const generation = roomGeneration;
  const uid = me.uid;

  reactionBusy = true;

  openReaction = null;

  try {
    if (demo) {
      const list = demoMessages(room);

      const target = list.find((m) => m.id === item.id);

      if (!target) return;

      target.reactions = {
        ...(target.reactions || {}),
      };

      if (target.reactions[uid] === emoji) {
        delete target.reactions[uid];
      } else {
        target.reactions[uid] = emoji;
      }

      write("messages:" + room.key, list);

      if (generation === roomGeneration) {
        latestMessages = list.slice(-100);
        renderMessages();
      }
    } else {
      const path = firebase.doc(roomCollection(room), item.id);

      await firebase.updateDoc(
        path,
        new firebase.FieldPath("reactions", uid),
        item.reactions?.[uid] === emoji
          ? firebase.deleteField()
          : emoji,
      );

      if (generation === roomGeneration) {
        renderMessages();
      }
    }
  } catch (error) {
    console.error(error);

    if (generation === roomGeneration) {
      setError(explain(error));
    }
  } finally {
    reactionBusy = false;
  }
}

// ===============================
// الإيموجي داخل الرسالة
// ===============================

for (const emoji of emojis) {
  const button = document.createElement("button");

  button.type = "button";
  button.textContent = emoji;

  button.onclick = () => {
    const start =
      messageInput.selectionStart ?? messageInput.value.length;

    const end = messageInput.selectionEnd ?? start;

    const candidate =
      messageInput.value.slice(0, start) +
      emoji +
      messageInput.value.slice(end);

    if (candidate.length > 500) return;

    messageInput.value = candidate;

    messageInput.focus();

    messageInput.setSelectionRange(
      start + emoji.length,
      start + emoji.length,
    );

    updateSend();
  };

  $("emojiGrid").append(button);
}

$("emojiButton").onclick = () => {
  $("emojiPanel").hidden = !$("emojiPanel").hidden;

  $("emojiButton").setAttribute(
    "aria-expanded",
    String(!$("emojiPanel").hidden),
  );
};

$("closeEmoji").onclick = () => {
  $("emojiPanel").hidden = true;

  $("emojiButton").setAttribute("aria-expanded", "false");
};

// ===============================
// الثيمات
// ===============================

function themeKey() {
  return "theme:" + me.uid + ":" + currentRoom.key;
}

function applyTheme() {
  if (!me) return;

  const selected = read(themeKey(), "midnight");

  messages.dataset.theme = themes.some(
    (t) => t[0] === selected,
  )
    ? selected
    : "midnight";

  $("themeOptions").replaceChildren();

  for (const [key, label] of themes) {
    const button = document.createElement("button");

    button.type = "button";

    button.className =
      "theme-option" +
      (key === messages.dataset.theme ? " selected" : "");

    button.setAttribute(
      "aria-pressed",
      String(key === messages.dataset.theme),
    );

    const swatch = document.createElement("div");

    swatch.className = "swatch " + key;

    const text = document.createElement("span");

    text.textContent = label;

    button.append(swatch, text);

    button.onclick = () => {
      write(themeKey(), key);
      applyTheme();
    };

    $("themeOptions").append(button);
  }
}

// ===============================
// إعدادات الحساب والبلوك
// ===============================

async function loadBlockedUsers() {
  blockedIds = new Set();

  if (!me) return;

  if (demo) {
    blockedIds = new Set(read("blocked:" + me.uid, []));
    return;
  }

  try {
    // مهم: نضيف limit حتى يتوافق الاستعلام مع قواعد Firestore.
    const blockedQuery = firebase.query(
      firebase.collection(
        firebase.db,
        "profiles",
        me.uid,
        "blocked",
      ),
      firebase.limit(100),
    );

    const snap = await firebase.getDocs(blockedQuery);

    blockedIds = new Set(
      snap.docs.map((item) => item.id),
    );
  } catch (error) {
    console.warn("تعذر تحميل المحظورين", error);
  }
}

function settingsMessage(message = "", error = false) {
  const node = $("settingsMessage");

  node.textContent = message;

  node.classList.toggle("error", error);
}

function nameChangeAvailableAt() {
  const value = myProfileData.nameChangedAt;

  if (!value) return 0;

  if (typeof value.toMillis === "function") {
    return value.toMillis() + 30 * 86400000;
  }

  const date = new Date(value).getTime();

  return Number.isFinite(date)
    ? date + 30 * 86400000
    : 0;
}

function refreshNameChangeHint() {
  const until = nameChangeAvailableAt();

  const remaining = until - Date.now();

  const button = $("saveNameButton");

  if (remaining > 0) {
    const days = Math.ceil(remaining / 86400000);

    $("nameChangeHint").textContent =
      `يمكنك تغيير الاسم مرة أخرى بعد ${days} يوم تقريبًا.`;

    button.disabled = true;
  } else {
    $("nameChangeHint").textContent =
      "يمكنك تغيير الاسم الآن. بعد الحفظ لن تستطيع تغييره لمدة 30 يومًا.";

    button.disabled = false;
  }
}

async function renderBlockedUsers() {
  const list = $("blockedUsersList");

  list.replaceChildren();

  if (!blockedIds.size) {
    list.textContent = "لا يوجد أعضاء في قائمة الحظر.";
    return;
  }

  for (const uid of blockedIds) {
    const row = document.createElement("div");

    row.className = "blocked-user-row";

    const label = document.createElement("span");

    const person = people.find((item) => item.uid === uid);

    label.textContent = person?.name || "عضو محظور";

    const button = document.createElement("button");

    button.type = "button";
    button.textContent = "فك الحظر";

    button.onclick = async () => {
      await setBlocked(uid, false);
      await renderBlockedUsers();
    };

    row.append(label, button);

    list.append(row);
  }
}

async function setBlocked(uid, blocked) {
  if (!me || !uid || uid === me.uid) return;

  try {
    if (demo) {
      const values = new Set(
        read("blocked:" + me.uid, []),
      );

      blocked ? values.add(uid) : values.delete(uid);

      write("blocked:" + me.uid, [...values]);
    } else {
      const ref = firebase.doc(
        firebase.db,
        "profiles",
        me.uid,
        "blocked",
        uid,
      );

      if (blocked) {
        await firebase.setDoc(ref, {
          createdAt: firebase.serverTimestamp(),
        });
      } else {
        await firebase.deleteDoc(ref);
      }
    }

    blocked
      ? blockedIds.add(uid)
      : blockedIds.delete(uid);

    renderPeople();
    renderMessages();

    if (currentRoom.peer?.uid === uid) {
      $("blockUserButton").textContent = blocked
        ? "✓ فك الحظر"
        : "⊘ حظر العضو";
    }

    settingsMessage(
      blocked ? "تم حظر العضو." : "تم فك الحظر.",
    );
  } catch (error) {
    settingsMessage(
      "تعذر تنفيذ العملية: " + explain(error),
      true,
    );
  }
}

$("settingsButton").onclick = async () => {
  if (!me) return;

  $("settingsName").value = me.name;

  $("hideProfileToggle").checked =
    myProfileData.hidden === true;

  settingsMessage();

  refreshNameChangeHint();

  $("settingsOverlay").hidden = false;

  await renderBlockedUsers();
};

$("closeSettings").onclick = () => {
  $("settingsOverlay").hidden = true;
};

$("settingsOverlay").addEventListener("click", (event) => {
  if (event.target === $("settingsOverlay")) {
    $("settingsOverlay").hidden = true;
  }
});

$("saveNameButton").onclick = async () => {
  if (!me) return;

  const name = $("settingsName").value.trim();

  if (name.length < 1 || name.length > 40) {
    settingsMessage(
      "الاسم لازم يكون من 1 إلى 40 حرفًا.",
      true,
    );
    return;
  }

  if (name === me.name) {
    settingsMessage("الاسم لم يتغير.");
    return;
  }

  if (Date.now() < nameChangeAvailableAt()) {
    refreshNameChangeHint();
    return;
  }

  const button = $("saveNameButton");

  button.disabled = true;

  try {
    if (demo) {
      const directory = read("people", {});

      directory[me.uid] = {
        ...me,
        name,
      };

      write("people", directory);

      myProfileData.nameChangedAt = Date.now();
    } else {
      await firebase.updateDoc(
        firebase.doc(firebase.db, "profiles", me.uid),
        {
          name,
          nameChangedAt: firebase.serverTimestamp(),
        },
      );

      myProfileData.nameChangedAt = {
        toMillis: () => Date.now(),
      };
    }

    me = {
      ...me,
      name,
    };

    myProfileData.name = name;

    $("myName").textContent = name;

    $("myAvatar").textContent =
      Array.from(name)[0] || "ل";

    settingsMessage("تم تغيير الاسم بنجاح.");

    refreshNameChangeHint();

    renderPeople();
  } catch (error) {
    settingsMessage(
      "تعذر تغيير الاسم: " + explain(error),
      true,
    );

    button.disabled = false;
  }
};

$("hideProfileToggle").onchange = async (event) => {
  if (!me) return;

  const hidden = event.target.checked;

  try {
    if (demo) {
      const directory = read("people", {});

      directory[me.uid] = {
        ...me,
        hidden,
      };

      write("people", directory);
    } else {
      await firebase.updateDoc(
        firebase.doc(firebase.db, "profiles", me.uid),
        {
          hidden,
        },
      );
    }

    myProfileData.hidden = hidden;

    settingsMessage(
      hidden
        ? "تم إخفاء حسابك من قائمة الأعضاء."
        : "حسابك ظاهر الآن في قائمة الأعضاء.",
    );

    renderPeople();
  } catch (error) {
    event.target.checked = !hidden;

    settingsMessage(
      "تعذر حفظ إعداد الظهور: " + explain(error),
      true,
    );
  }
};

$("blockUserButton").onclick = async () => {
  const peer = currentRoom.peer;

  if (!peer) return;

  await setBlocked(
    peer.uid,
    !blockedIds.has(peer.uid),
  );
};

$("themeButton").onclick = () => {
  $("themeMenu").hidden = !$("themeMenu").hidden;

  $("themeButton").setAttribute(
    "aria-expanded",
    String(!$("themeMenu").hidden),
  );
};

// ===============================
// تسجيل الخروج
// ===============================

$("logout").onclick = async () => {
  if (sending || deletingMessage) return;

  roomGeneration++;

  if (unsubscribeMessages) {
    unsubscribeMessages();
  }

  if (unsubscribeTotoPrivate) {
    unsubscribeTotoPrivate();
  }

  unsubscribeTotoPrivate = null;

  if (unsubscribePeople) {
    unsubscribePeople();
  }

  unsubscribeMessages = null;
  unsubscribePeople = null;

  me = null;
  ready = false;

  latestMessages = [];
  publicRoomMessages = [];
  privateTotoMessages = [];

  blockedIds = new Set();

  messages.replaceChildren();

  people = [];

  closePanels();

  updateSend();

  chat.hidden = true;
  login.hidden = false;

  hideVerification();
  clearPasswords();
  authMessage();

  setStatus(demo ? "تجربة محلية" : "جاهز للدخول");

  if (!demo && firebase) {
    disableLogin(true);

    try {
      await firebase.signOut(firebase.auth);
    } catch (error) {
      $("loginError").textContent = explain(error);
    } finally {
      disableLogin(false);
    }
  }
};

// ===============================
// مزامنة التخزين المحلي
// ===============================

window.addEventListener("storage", (event) => {
  if (!demo || !me) return;

  if (event.key === appKey + "people") {
    people = Object.values(read("people", {}));

    renderPeople();
  }

  if (
    event.key === appKey + "messages:" + currentRoom.key
  ) {
    latestMessages = demoMessages(currentRoom).slice(-100);

    renderMessages();
  }
});

// ===============================
// تشغيل الموقع
// ===============================

setStatus(demo ? "تجربة محلية" : "جاهز للدخول");

$("demoNote").hidden = !demo;

$("googleButton").hidden = false;

showEmailMode("signin");

updateSend();

// تحميل Firebase
if (!demo) {
  disableLogin(true);

  setupFirebase()
    .then(async () => {
      setStatus("جاهز للدخول");

      const user = firebase.auth.currentUser;

      if (user) {
        if (user.isAnonymous) {
          const savedName = read(
            "guestName:" + user.uid,
            "",
          );

          if (savedName) {
            await enter({
              uid: user.uid,
              name: savedName,
            });
          }
        } else {
          await verifiedEntry(user);
        }
      }
    })
    .catch((error) => {
      console.error(error);

      setStatus("تعذر الاتصال");

      $("loginError").textContent = explain(error);
    })
    .finally(() => {
      disableLogin(false);
    });
}
