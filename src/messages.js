// -----------------------------------------------------------------------------
// Texts sent from the container (action messages, connection status, errors),
// in the four languages of the Gladys interface. German says "du", Spanish
// "usted".
//
// Gladys shows in green what an action handler resolves and in red what it
// throws: every failure throws an ActionFailure whose message is the
// multi-language object; only real successes are resolved.
// -----------------------------------------------------------------------------

export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

export const INIT_FAILED = {
  en: 'Initialization failed, check the integration logs.',
  fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
  de: 'Initialisierung fehlgeschlagen, sieh dir die Protokolle der Integration an.',
  es: 'La inicialización ha fallado, consulte los registros de la integración.',
};

// Connection status while the core refuses the mediated SSDP search.
export const SEARCH_UNAVAILABLE = {
  en: 'Gladys cannot search the network for UPnP devices: update Gladys (5.2 or later).',
  fr: 'Gladys ne peut pas rechercher les appareils UPnP du réseau : mettez Gladys à jour (5.2 ou plus).',
  de: 'Gladys kann das Netzwerk nicht nach UPnP-Geräten durchsuchen: Aktualisiere Gladys (5.2 oder neuer).',
  es: 'Gladys no puede buscar dispositivos UPnP en la red: actualice Gladys (5.2 o posterior).',
};

// Connection status and action message when a search fails for another reason.
export const SEARCH_FAILED = {
  en: 'The UPnP search of Gladys failed, it will be tried again at the next interval.',
  fr: 'La recherche UPnP de Gladys a échoué, elle sera relancée au prochain intervalle.',
  de: 'Die UPnP-Suche von Gladys ist fehlgeschlagen, sie wird beim nächsten Intervall wiederholt.',
  es: 'La búsqueda UPnP de Gladys ha fallado, se repetirá en el próximo intervalo.',
};

export const NOTHING_FOUND = {
  en: 'No UPnP device answered. Check that the devices are on and that the Gladys host lets SSDP answers in (UDP).',
  fr: "Aucun appareil UPnP n'a répondu. Vérifiez qu'ils sont allumés et que la machine de Gladys laisse entrer les réponses SSDP (UDP).",
  de: 'Kein UPnP-Gerät hat geantwortet. Prüfe, ob die Geräte an sind und der Gladys-Rechner SSDP-Antworten (UDP) durchlässt.',
  es: 'Ningún dispositivo UPnP ha respondido. Compruebe que están encendidos y que el equipo de Gladys deja entrar las respuestas SSDP (UDP).',
};

export const UNKNOWN_DEVICE = {
  en: 'This device is not a UPnP device of the integration.',
  fr: "Cet appareil n'est pas un appareil UPnP de l'intégration.",
  de: 'Dieses Gerät ist kein UPnP-Gerät der Integration.',
  es: 'Este dispositivo no es un dispositivo UPnP de la integración.',
};

/** "3 devices answered: TV, NAS, Box. Add them in the Discover tab." */
export function foundReport(names) {
  const count = names.length;
  // A toast is cut at 200 characters: the list holds 80 at most.
  let list = names.slice(0, 5).join(', ');
  if (count > 5 || list.length > 80) {
    list = `${list.slice(0, 79)}…`;
  }
  return {
    en: `${count} device(s) answered: ${list}. Add the ones to follow in the Discover tab.`,
    fr: `${count} appareil(s) ont répondu : ${list}. Ajoutez ceux à suivre dans l'onglet Découverte.`,
    de: `${count} Gerät(e) haben geantwortet: ${list}. Füge die zu verfolgenden im Tab „Entdecken“ hinzu.`,
    es: `${count} dispositivo(s) han respondido: ${list}. Añada los que quiera seguir en la pestaña Descubrir.`,
  };
}
