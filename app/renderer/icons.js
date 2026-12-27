'use strict';
/* Yagona professional SVG ikonka tizimi: UI, agent avatars va Virtual Ofis. */
window.StudioIcons = (() => {
  const CYAN = '#25f4ee';
  const RED = '#fe2c55';
  // 24x24 katakdagi chiziqli belgilar
  const GLYPHS = {
    home: 'M4 11 12 4l8 7M6 10v9h4v-5h4v5h4v-9',
    chat: 'M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8l-5 4v-4H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM8 11h.01M12 11h.01M16 11h.01',
    office: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
    mic: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6',
    phone: 'M6.6 3.5 9.5 8 7.6 10a12 12 0 0 0 6.4 6.4l2-1.9 4.5 2.9-.9 2.6c-.3.8-1.1 1.3-2 1.2C9.9 20.400 3.600 14.100 2.800 6.400c-.1-.9.4-1.7 1.2-2z',
    sticker: 'M12 3a9 9 0 1 0 9 9l-9-9zM12 3v5a4 4 0 0 0 4 4h5M8.500 14.500c1 1.300 2.200 2 3.500 2',
    format: 'M3 18 8 6l5 12M4.700 14h6.600M20.500 18v-7M20.500 14.500a3 3 0 1 0-6 0 3 3 0 0 0 6 0z',
    gif: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM10 10.500a2 2 0 1 0 0 3V12H8.700M13 9.500v5M16 14.500v-5h2.500M16 12h2',
    dice: 'M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM8.500 8.500h.01M15.500 8.500h.01M12 12h.01M8.500 15.500h.01M15.500 15.500h.01',
    back: 'M19 12H5M11 6l-6 6 6 6',
    next: 'M9 5l7 7-7 7',
    prev: 'M15 5l-7 7 7 7',
    bookmark: 'M7 4h10a1 1 0 0 1 1 1v15l-6-4.2L6 20V5a1 1 0 0 1 1-1z',
    story: 'M12 21a9 9 0 0 1 0-18M15.500 3.700a9 9 0 0 1 3.300 2.400M20.700 9.800a9 9 0 0 1 0 4.400M18.800 17.900a9 9 0 0 1-3.300 2.400M12 8.500v7M8.500 12h7',
    logout: 'M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5M15 8l4 4-4 4M19 12H9',
    users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c0-3.3 2.7-6 6-6s6 2.700 6 6M16 4.500a3.500 3.500 0 0 1 0 6.400M18 14.500c1.800.900 3 2.900 3 5.500',
    layers: 'M12 3 3 8l9 5 9-5zM3 12.500l9 5 9-5M3 17l9 5 9-5',
    grid: 'M4 4h6.500v6.500H4zM13.500 4H20v6.500h-6.500zM4 13.500h6.500V20H4zM13.500 13.500H20V20h-6.500z',
    list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
    folderPlus: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 10.500v5M9.500 13h5',
    folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
    chart: 'M4 20h16M6 20v-6h3v6M11 20V9h3v11M16 20V4h3v16',
    terminal: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM7 9l3 3-3 3M13 15h4',
    settings: 'M4 7h9M17 7h3M15 5v4M4 17h3M11 17h9M9 15v4M4 12h11M19 12h1M17 10v4',
    rocket: 'M5 15c-1.500 1.200-2 5-2 5s3.800-.5 5-2M9 14l-2-2c2-6 7-9 13-9 0 6-3 11-9 13zM15 9h.01',
    crown: 'M4 18h16M4 15 3 6l5 4 4-6 4 6 5-4-1 9z',
    spark: 'M11 3c.800 5 2.500 7 8 8-5.500 1-7.200 3-8 8-.800-5-2.500-7-8-8 5.500-1 7.200-3 8-8zM19 3v4M17 5h4',
    send: 'M21 3 3 11l7 3 3 7zM10 14 21 3',
    shield: 'M12 3l8 3v5c0 5-3.500 8.500-8 10-4.500-1.500-8-5-8-10V6zM8.500 12l2.500 2.500 4.500-5',
    code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16',
    trend: 'M4 20h16M6 20v-5M11 20v-8M16 20v-6M4 10l5-4 3 2 7-5M15 3h4v4',
    pen: 'M12 3l6 9-2.500 6h-7L6 12zM12 3v7M12 12.500a1.500 1.500 0 1 0 0-.01M9 21h6',
    doc: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
    refresh: 'M20 11a8 8 0 0 0-14.500-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14.500 4L20 15M20 20v-5h-5',
    bolt: 'M13 3 5 13h6l-1 8 8-10h-6z',
    theme: 'M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9z',
    search: 'M11 4.500a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13zM20 20l-4.200-4.200',
    brain: 'M9.5 4.5a3 3 0 0 0-5.8 1.2A3.5 3.5 0 0 0 4 14.5 3.5 3.5 0 0 0 8 20h1.5V4.5zM14.5 4.5a3 3 0 0 1 5.8 1.2A3.5 3.5 0 0 1 20 14.5a3.5 3.5 0 0 1-4 5.5h-1.5V4.5zM9.5 9h5M9.5 14h5',
    activity: 'M3 12h4l2-6 4 12 2-6h6',
    bot: 'M8 8h8a3 3 0 0 1 3 3v7H5v-7a3 3 0 0 1 3-3zM12 3v5M9 13h.01M15 13h.01M9 17h6',
    close: 'M6 6l12 12M18 6 6 18',
    minimize: 'M5 12h14',
    maximize: 'M5 5h14v14H5z',
    restore: 'M8 8h11v11H8zM5 16V5h11',
    check: 'M5 12l4 4L19 6',
    x: 'M6 6l12 12M18 6 6 18',
    plus: 'M12 5v14M5 12h14',
    alert: 'M12 3 2.5 20h19zM12 9v5M12 17h.01',
    info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v6M12 7h.01',
    download: 'M12 3v12M7 10l5 5 5-5M4 21h16',
    upload: 'M12 16V4M7 9l5-5 5 5M4 21h16',
    paperclip: 'M8 12l6-6a3 3 0 0 1 4.2 4.2l-7.8 7.8a5 5 0 0 1-7-7l7.8-7.8',
    image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M16 9h.01',
    play: 'M8 5l11 7-11 7z',
    pause: 'M8 5v14M16 5v14',
    stop: 'M6 6h12v12H6z',
    clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
    lock: 'M6 10h12v11H6zM9 10V7a3 3 0 0 1 6 0v3',
    key: 'M14 10a4 4 0 1 0-4 4l-7 7v-3h3v-3h3v-3a4 4 0 0 0 5-2zM16 7h.01',
    trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6',
    compass: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM15.5 8.5l-2 5-5 2 2-5z',
    inbox: 'M4 5h16v14H4zM4 14h5l2 3h2l2-3h5',
    wallet: 'M4 6h14a2 2 0 0 1 2 2v11H4zM4 6V4h12v2M16 12h4v4h-4',
    hash: 'M9 3 7 21M17 3l-2 18M4 9h16M3 15h16',
    cloud: 'M7 18a4 4 0 0 1-.5-8A6 6 0 0 1 18 8a5 5 0 0 1 1 10z',
    book: 'M4 5a3 3 0 0 1 3-2h5v17H7a3 3 0 0 0-3 2zM20 5a3 3 0 0 0-3-2h-5v17h5a3 3 0 0 1 3 2z',
    volume: 'M4 10v4h4l5 4V6L8 10zM16 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12',
    volumeOff: 'M4 10v4h4l5 4V6L8 10zM17 9l5 6M22 9l-5 6',
    bulb: 'M9 18h6M10 21h4M8 14a5 5 0 1 1 8 0c-1 1-1 2-1 4H9c0-2 0-3-1-4z',
    target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
    gem: 'M4 9l4-5h8l4 5-8 11zM4 9h16M8 4l4 16 4-16',
    leaf: 'M20 4C10 4 4 9 4 16c0 2 1 4 3 4 7 0 13-6 13-16zM4 20 16 8',
    scale: 'M12 3v18M5 6h14M7 6l-4 7h8zM17 6l-4 7h8z',
    bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9zM10 21h4',
    bellOff: 'M18 8a6 6 0 0 0-9-5M6 8c0 7-3 7-3 9h14M10 21h4M3 3l18 18',
    globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
    link: 'M10 13a5 5 0 0 0 7.1.1l2-2a5 5 0 0 0-7.1-7.1l-1.1 1.1M14 11a5 5 0 0 0-7.1-.1l-2 2A5 5 0 0 0 12 20l1.1-1.1',
    pin: 'M12 21s7-6.1 7-12a7 7 0 1 0-14 0c0 5.9 7 12 7 12zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
    user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4.4 3.6-8 8-8s8 3.6 8 8',
    game: 'M8 7h8a5 5 0 0 1 4.8 6.4l-1.2 4a2.5 2.5 0 0 1-4.2 1L14 16h-4l-1.4 2.4a2.5 2.5 0 0 1-4.2-1l-1.2-4A5 5 0 0 1 8 7zM8 10v4M6 12h4M16 11h.01M18 14h.01',
    lifeBuoy: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM5.6 5.6l3.8 3.8M14.6 14.6l3.8 3.8M18.4 5.6l-3.8 3.8M9.4 14.6l-3.8 3.8',
    video: 'M4 5h16v14H4zM10 9l5 3-5 3z',
    camera: 'M3 7h11a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zM15 11l6-3.500v9L15 13',
    camOff: 'M9 7h5a1 1 0 0 1 1 1v5M15 11l6-3.500v9l-3-1.700M14.500 17H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h1M3 3l18 18',
    micOff: 'M15 10V6a3 3 0 0 0-5.800-1.100M9 9v2a3 3 0 0 0 4.500 2.600M6 11a6 6 0 0 0 9.300 5M18 11a6 6 0 0 1-.700 2.800M12 17v4M9 21h6M3 3l18 18',
    screen: 'M3 5h18v11H3zM9 20h6M12 16v4M12 13V8M9.500 10.500 12 8l2.500 2.500',
    hangup: 'M3 14.500c0-1 .300-1.900 1-2.600a11.500 11.500 0 0 1 16 0c.700.700 1 1.600 1 2.600v1a1 1 0 0 1-1.200 1l-3.300-.700a1 1 0 0 1-.800-1v-2a11 11 0 0 0-7.400 0v2a1 1 0 0 1-.800 1l-3.300.700a1 1 0 0 1-1.200-1z',
    phoneMissed: 'M6.6 3.5 9.5 8 7.6 10a12 12 0 0 0 6.4 6.4l2-1.9 4.5 2.9-.9 2.6c-.3.8-1.1 1.3-2 1.2C9.9 20.4 3.6 14.1 2.8 6.4c-.1-.9.4-1.700 1.2-2z M16 4l5 5M21 4l-5 5',
    callIn: 'M6.6 3.5 9.5 8 7.6 10a12 12 0 0 0 6.4 6.4l2-1.9 4.5 2.9-.9 2.6c-.3.8-1.1 1.3-2 1.2C9.9 20.4 3.6 14.1 2.8 6.4c-.1-.9.4-1.700 1.2-2z M21 3l-6 6M15 4.500V9h4.500',
    callOut: 'M6.6 3.5 9.5 8 7.6 10a12 12 0 0 0 6.4 6.4l2-1.9 4.5 2.9-.9 2.6c-.3.8-1.1 1.3-2 1.2C9.9 20.4 3.6 14.1 2.8 6.4c-.1-.9.4-1.700 1.2-2z M15 9l6-6M16.500 3H21v4.500',
    archive: 'M3 5h18v4H3zM5 9v11h14V9M10 13h4',
    block: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM5.700 5.700l12.600 12.600',
    calendar: 'M4 6h16v15H4zM4 10h16M8 3v4M16 3v4',
    translate: 'M3 6h10M8 4v2M11 6c-1 4-4 7-7 8M6 9c1 2 3 4 6 5M12 20l4.500-10L21 20M13.500 17h6',
    tasks: 'M4 6l1.500 1.500L8 5M4 12l1.500 1.500L8 11M4 18l1.500 1.500L8 17M11 6h9M11 12h9M11 18h9',
    edit: 'M4 20h4L19 9a2.800 2.800 0 0 0-4-4L4 16zM13.500 6.500l4 4',
    copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
    tack: 'M9 3h6l-1 6 3 3v2H7v-2l3-3zM12 14v7',
    music: 'M9 18V5l10-2v13M9 18a3 3 0 1 1-3-3 3 3 0 0 1 3 3zM19 16a3 3 0 1 1-3-3 3 3 0 0 1 3 3z',
    package: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
    coffee: 'M4 8h12v7a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM16 9h2a3 3 0 0 1 0 6h-2M7 3v2M11 3v2',
    reply: 'M9 7 4 12l5 5M4 12h9a6 6 0 0 1 6 6v1',
    forward: 'M15 7l5 5-5 5M20 12h-9a6 6 0 0 0-6 6v1',
    more: 'M5 12h.01M12 12h.01M19 12h.01',
    eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    smile: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 14a5 5 0 0 0 8 0M9 9h.01M15 9h.01',
    rotate: 'M20 11a8 8 0 1 0-2.300 5.700M20 4v7h-7',
    zoomIn: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20.500 20.500 16 16M11 8v6M8 11h6',
    zoomOut: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20.500 20.500 16 16M8 11h6',
    expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
    shrink: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5',
    pip: 'M3 5h18v14H3zM12 12h7v5h-7z',
    shuffle: 'M17 4l3 3-3 3M17 14l3 3-3 3M4 7h3c6 0 5 10 11 10h2M4 17h3c1.800 0 3-.900 3.900-2.200M13.300 9C14.300 7.700 15.700 7 18 7h2',
    repeat: 'M17 3l3 3-3 3M4 11V9a3 3 0 0 1 3-3h13M7 21l-3-3 3-3M20 13v2a3 3 0 0 1-3 3H4',
    skipNext: 'M6 5l9 7-9 7zM18 5v14',
    skipBack: 'M18 5l-9 7 9 7zM6 5v14',
    devices: 'M3 5h13v9H3zM7 18h5M18 9h3v10h-5v-3',
    camSwitch: 'M4 8h4l1.500-3h5L16 8h4v11H4zM9 13a3 3 0 0 1 5-1.500M15 14a3 3 0 0 1-5 1.500',
    jump: 'M5 4h14v11H9l-4 4zM9 9h6M12 6.500v5',
    palette: 'M12 3a9 9 0 1 0 0 18c1.500 0 2-1 1.500-2.200-.5-1.300.300-2.800 2-2.800H18a3 3 0 0 0 3-3c0-5.500-4-10-9-10zM7.500 11h.01M11 7.500h.01M15.500 8.500h.01',
  };

  function glyph(g, name, size, width) {
    const path = new Path2D(GLYPHS[name] || GLYPHS.spark);
    g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = width;
    const k = (size * 0.56) / 24, o = (size - 24 * k) / 2, shift = size * 0.022;
    for (const [color, dx] of [[CYAN, -shift], [RED, shift], ['#ffffff', 0]]) {
      g.save(); g.translate(o + dx, o + dx * 0.7); g.scale(k, k); g.strokeStyle = color; g.stroke(path); g.restore();
    }
  }

  // faqat belgining o'zi: fon va ramkasiz, geometrik rangli shakl (canvas o'lchami size x size)
  const SOLID = new Set(['crown', 'spark', 'send', 'shield', 'pen', 'doc', 'chat', 'trend', 'code']);
  function tile(g, name, size, accent) {
    const path = new Path2D(GLYPHS[name] || GLYPHS.spark);
    const k = (size * 0.78) / 24, o = (size - 24 * k) / 2, shift = size * 0.032;
    const layer = (color, dx, width, blur) => {
      g.save(); g.translate(o + dx, o + dx * 0.7); g.scale(k, k);
      g.shadowColor = color; g.shadowBlur = blur; g.strokeStyle = color; g.lineWidth = width; g.stroke(path); g.restore();
    };
    g.lineCap = 'round'; g.lineJoin = 'round';
    if (SOLID.has(name) && name !== 'trend' && name !== 'code') {
      g.save(); g.translate(o, o); g.scale(k, k);
      const fill = g.createLinearGradient(4, 3, 20, 21);
      fill.addColorStop(0, CYAN); fill.addColorStop(0.5, accent); fill.addColorStop(1, RED);
      g.globalAlpha = 0.5; g.fillStyle = fill; g.fill(path); g.restore();
    }
    layer(accent, 0, 3, size * 0.11);
    layer(CYAN, -shift, 2.4, 0);
    layer(RED, shift, 2.4, 0);
    layer('#ffffff', 0, 2.1, 0);
  }

  // DOM uchun kichik SVG (menyu va sarlavhalar)
  function svg(name) {
    const NS = 'http://www.w3.org/2000/svg';
    const root = document.createElementNS(NS, 'svg');
    root.setAttribute('viewBox', '0 0 24 24'); root.setAttribute('width', '24'); root.setAttribute('height', '24'); root.setAttribute('aria-hidden', 'true'); root.classList.add('si');
    for (const [cls, dx] of [['si-c', -0.8], ['si-r', 0.8], ['si-w', 0]]) {
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', GLYPHS[name] || GLYPHS.spark); p.setAttribute('class', cls);
      if (dx) p.setAttribute('transform', `translate(${dx} ${dx * 0.7})`);
      root.appendChild(p);
    }
    return root;
  }

  /* UI ikonkalari: bitta 24x24 SVG manba. Telegram xabar matni/reactions
     [data-raw-emoji] ichida qoladi; interface emoji'lari esa shu ro'yxatdan almashtiriladi. */
  const VIEWS = {
    overview: ['home', '#3b8cff'], chat: ['chat', '#30d158'], ofis: ['office', '#5ac8fa'], voice: ['mic', '#ff9f0a'], call: ['phone', '#30d158'],
    account: ['send', '#2aabee'], brain: ['brain', '#ff6fae'], agents: ['users', '#7d7aff'], projects: ['folder', '#ffd60a'], metrics: ['chart', '#3b8cff'],
    activity: ['activity', '#ff453a'], terminal: ['terminal', '#8e8e93'], settings: ['settings', '#8e8e93'], updates: ['rocket', '#ff9f0a'], upgrade: ['code', '#bf7af5'],
  };
  const VIEW_ICONS = Object.fromEntries(Object.entries(VIEWS).map(([key, value]) => [key, value[0]]));
  const AGENTS = { jarvis: 'brain', kibriddin: 'crown', reception: 'user', peter: 'doc', mark: 'pen', jackson: 'code', tester: 'shield', 'abbos-marketing': 'trend', gemini: 'bolt' };
  const AGENT_AVATAR = { ...AGENTS, boss: 'crown', akkaunt: 'send' };
  const RAW = '[data-raw-emoji]';
  const LEAD = /^[\s\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\u{1F1E6}-\u{1F1FF}\u20e3\u200d\ufe0f◉✓✔↩↗↶⋯]+/u;
  const BY_EMOJI = {
    '🏠': 'home', '💬': 'chat', '💭': 'chat', '🏢': 'office', '🎙': 'mic', '🎤': 'mic', '📞': 'phone', '☎': 'phone', '📱': 'phone',
    '✈': 'send', '🚀': 'rocket', '🧠': 'brain', '🤖': 'bot', '👻': 'bot', '🧑': 'users', '👨': 'users', '👥': 'users', '👔': 'crown', '👑': 'crown',
    '📁': 'folder', '📂': 'folder', '🗂': 'folder', '🗃': 'folder', '📊': 'chart', '☑': 'tasks', '📈': 'trend', '📉': 'trend', '📡': 'activity',
    '🖥': 'terminal', '⚙': 'settings', '🛠': 'settings', '🔧': 'settings', '🎛': 'settings', '🔍': 'search', '⚡': 'bolt',
    '🛡': 'shield', '🩺': 'shield', '🧪': 'shield', '💻': 'code', '🎨': 'pen', '✏': 'pen', '📝': 'doc', '📄': 'doc', '📜': 'doc', '📋': 'doc',
    '🔐': 'lock', '🔒': 'lock', '🔑': 'key', '🔄': 'refresh', '🔁': 'refresh', '🧹': 'refresh', '🆕': 'spark', '✨': 'spark', '🪄': 'spark',
    '🔔': 'bell', '🔕': 'bellOff', '▶': 'play', '⏸': 'pause', '⏹': 'stop', '🛑': 'stop', '⏱': 'clock', '⌚': 'clock', '🕐': 'clock',
    '❌': 'x', '✕': 'x', '✖': 'x', '✅': 'check', '✔': 'check', '✓': 'check', '⚠': 'alert', '❗': 'alert', 'ℹ': 'info', 'ⓘ': 'info',
    '📥': 'download', '⬇': 'download', '📤': 'upload', '⬆': 'upload', '📎': 'paperclip', '🖼': 'image', '🎬': 'video', '🎵': 'music',
    '🌐': 'globe', '🔗': 'link', '📍': 'pin', '👤': 'user', '💁': 'user', '🎯': 'target', '🍃': 'leaf', '💎': 'gem',
    '🔊': 'volume', '🔇': 'volumeOff', '💡': 'bulb', '⛶': 'maximize', '🗕': 'minimize', '🗖': 'maximize', '🗗': 'restore',
    '🗑': 'trash', '🧭': 'compass', '📨': 'inbox', '📦': 'package', '💵': 'wallet', '🔢': 'hash', '🌫': 'cloud',
    '📖': 'book', '⚖': 'scale', '🕹': 'game', '☕': 'coffee', '🛟': 'lifeBuoy',
    '↩': 'reply', '↗': 'forward', '↶': 'refresh', '⋯': 'more', '👁': 'eye', '😊': 'smile', '😀': 'smile', '😂': 'smile',
    '📹': 'video', '🎞': 'video', '🎧': 'music', '🗄': 'package',
    '📭': 'inbox', '⏳': 'clock', '⌛': 'clock', '🕓': 'clock', '🟢': 'check', '🔴': 'x', '🟡': 'alert',
    '🤝': 'users', '🖱': 'terminal', '📢': 'volume',
    '🌓': 'theme', '🌙': 'theme', '☀': 'theme', '🔎': 'search', '🎚': 'settings', '⏰': 'clock',
  };

  function emojiName(value) {
    const text = String(value || '').trim();
    const first = [...text][0] || '';
    return BY_EMOJI[first] || BY_EMOJI[text] || '';
  }

  function iconBox(name, cls = '') {
    const box = document.createElement('span');
    box.className = `si-box ${cls}`.trim(); box.setAttribute('aria-hidden', 'true');
    box.appendChild(svg(name));
    return box;
  }

  function setIcon(el, name) {
    if (!el || el.closest(RAW)) return;
    el.replaceChildren(svg(name)); el.classList.add('si-done'); el.dataset.icon = name;
  }

  function swap(el, name, inline = false) {
    if (!el || el.closest(RAW)) return;
    const first = [...el.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
    if (first && LEAD.test(first.textContent)) first.textContent = first.textContent.replace(LEAD, '');
    for (const old of el.querySelectorAll(':scope > .nav-icon, :scope > .si-box, :scope > .mac-tile')) old.remove();
    el.prepend(iconBox(name, inline ? 'si-inline' : ''));
  }

  function tileEl(view, cls = '') {
    const [name, tint] = VIEWS[view] || ['spark', '#3b8cff'];
    const box = document.createElement('span'); box.className = `mac-tile ${cls}`.trim(); box.style.setProperty('--tile', tint);
    box.setAttribute('aria-hidden', 'true'); box.dataset.icon = name; box.classList.add('si-done'); box.appendChild(svg(name));
    return box;
  }

  function all(root, selector) {
    if (!root || (root.nodeType !== 1 && root.nodeType !== 9)) return [];
    const own = root.nodeType === 1 && root.matches(selector) ? [root] : [];
    return own.concat([...root.querySelectorAll(selector)]);
  }
  const usable = (el) => el && !el.closest(RAW);
  const UI_SELECTOR = 'button:not(.nav-item), h3, h4, .top-chip, .tb-btn, .footer-tool-btn, .cp-search-icon, .update-icon-box, .upgrade-lock-icon';
  const CLASS_ICONS = '.team-avatar, .call-avatar, .cm-avatar, .ch-empty-ico, .ch-job-ico, .ch-step > span:first-child, .ch-file, .ch-meta > span, .br-emoji, .cc-agent-icon, .act-error-icon, .act-empty-icon, .act-search-icon, .act-badge, .act-meta-item, .act-event-icon, .act-footer-item, .kpi-trend, .toast-item > span:first-child, .adc-avatar, .card-title, .br-search > span:first-child, #chatIdle > span:first-child, .g-ic, .key-status-badge, .modal-avatar, #custAgentAvatar, .cc-view label > span:first-child, .tg-media-icon, .tg-meta > span, .tg-peer-chip, .tg-side-foot > span:first-child, .tg-hint > span:first-child, .tg-avatar, .tg-confirm-icon, .tg-pop-icon, .tg-bar-icon, .tg-pinned-icon, .tg-info-note, .tg-type, .tg-verified, .tg-mute, .tg-pin, .tg-check, .tg-lock, .tg-play-badge';

  function replaceTiles(root) {
    for (const el of all(root, '.mac-tile:not(.si-done)')) {
      if (!usable(el)) continue;
      const name = el.dataset.icon || emojiName(el.textContent);
      if (name) setIcon(el, name);
    }
  }

  function replaceLeading(root) {
    for (const el of all(root, UI_SELECTOR)) {
      if (!usable(el) || el.classList.contains('si-done') || el.querySelector(':scope > .si-box, :scope > .si-done')) continue;
      const own = el.textContent.trim(); const ownName = emojiName(own);
      if (ownName && own.replace(LEAD, '').trim() === '') { setIcon(el, ownName); continue; }
      const node = [...el.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
      if (node && LEAD.test(node.textContent)) {
        const name = emojiName(node.textContent);
        if (name) { node.textContent = node.textContent.replace(LEAD, ''); el.prepend(iconBox(name, 'si-inline')); continue; }
      }
      for (const child of [...el.children]) {
        if (!usable(child) || child.matches('.mac-tile, .si-box, .si-done') || child.querySelector(':scope > .si')) continue;
        const childNode = [...child.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
        if (!childNode || !LEAD.test(childNode.textContent)) continue;
        const name = emojiName(childNode.textContent);
        if (name) { childNode.textContent = childNode.textContent.replace(LEAD, ''); child.prepend(iconBox(name, 'si-inline')); }
      }
    }
  }

  function replaceClassIcons(root) {
    for (const el of all(root, CLASS_ICONS)) {
      if (!usable(el) || el.classList.contains('si-done') || el.querySelector(':scope > .si')) continue;
      const name = (el.dataset.agent && AGENTS[el.dataset.agent]) || emojiName(el.textContent);
      if (!name) continue;
      if (el.textContent.replace(LEAD, '').trim() === '') { setIcon(el, name); continue; }
      const node = [...el.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
      if (node && LEAD.test(node.textContent)) {
        node.textContent = node.textContent.replace(LEAD, ''); el.prepend(iconBox(name, 'si-inline'));
      }
    }
  }

  function replaceOptions(root) {
    // <option> ichida SVG ko'rinmaydi: faqat emoji prefiksini olib tashlaymiz.
    for (const el of all(root, 'option')) {
      if (!usable(el)) continue;
      const node = [...el.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
      if (node && LEAD.test(node.textContent) && emojiName(node.textContent)) node.textContent = node.textContent.replace(LEAD, '');
    }
  }

  function replaceInline(root) {
    if (typeof document.createTreeWalker !== 'function') return;
    const selector = '.account-live-hint, .account-modal-note, .cc-muted, .cc-row-label small, .cc-view li';
    const segment = (text) => {
      if (typeof Intl !== 'undefined' && Intl.Segmenter) return [...new Intl.Segmenter('uz', { granularity: 'grapheme' }).segment(text)].map((x) => x.segment);
      return [...text];
    };
    for (const el of all(root, selector)) {
      if (!usable(el)) continue;
      const walker = document.createTreeWalker(el, 4); const nodes = []; let node;
      while ((node = walker.nextNode())) if (node.textContent && /\p{Extended_Pictographic}/u.test(node.textContent)) nodes.push(node);
      for (const textNode of nodes) {
        if (textNode.parentElement?.closest(RAW)) continue;
        const frag = document.createDocumentFragment();
        for (const part of segment(textNode.textContent)) {
          const name = emojiName(part);
          frag.appendChild(name ? iconBox(name, 'si-inline') : document.createTextNode(part));
        }
        textNode.replaceWith(frag);
      }
    }
  }

  const HEADER_SELECTOR = '.view-header h2, .act-header h2, .ov-head h2, .tg-side-title h2';
  function decorateHeaders(root) {
    for (const h of all(root, HEADER_SELECTOR)) {
      const view = h.closest('.view-panel')?.id.replace(/^view-/, '');
      const name = VIEW_ICONS[view];
      if (!name || !usable(h) || h.querySelector(':scope > .si-box, :scope > .si')) continue;
      swap(h, name);
    }
  }

  function scan(root = document) {
    decorateHeaders(root); replaceTiles(root); replaceLeading(root); replaceClassIcons(root); hydrateAvatars(root); replaceOptions(root); replaceInline(root);
  }

  function decorate() {
    for (const b of document.querySelectorAll('.nav-item[data-view]')) swap(b, VIEW_ICONS[b.dataset.view] || 'spark');
    const sidecar = document.querySelector('#sidecarStatusChip')?.previousElementSibling; if (sidecar) swap(sidecar, 'phone');
    scan(document);
  }

  function later() {
    scan(document);
    if (typeof MutationObserver === 'undefined' || !document.body) return;
    const pending = new Set(); let frame = 0;
    const raf = window.requestAnimationFrame || ((fn) => setTimeout(fn, 0));
    const flush = () => { frame = 0; for (const el of pending) if (el.isConnected) scan(el); pending.clear(); };
    const observer = new MutationObserver((list) => {
      for (const m of list) {
        const el = m.type === 'characterData' ? m.target.parentElement : (m.target.nodeType === 1 ? m.target : m.target.parentElement);
        if (el && !el.closest(RAW)) pending.add(el);
      }
      if (pending.size && !frame) frame = raf(flush);
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { decorate(); later(); });
    else { decorate(); later(); }
  }

  function avatarColor(value) {
    return /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(String(value || '')) ? value : '#6366f1';
  }

  // Agent avatar'i yagona SVG manbaidan yaratiladi. Fallback matn faqat SVG
  // mavjud bo'lmagandagi vaqtinchalik holat uchun ishlatiladi.
  function avatar(key, name, color, cls = '') {
    const safeKey = String(key || '');
    const node = document.createElement('span');
    node.className = `agent-avatar ${cls}`.trim();
    node.dataset.agentAvatar = safeKey;
    node.dataset.agent = safeKey;
    node.dataset.name = String(name || safeKey);
    node.dataset.color = avatarColor(color);
    node.style.setProperty('--avatar-c', node.dataset.color);
    node.setAttribute('aria-hidden', 'true');
    node.appendChild(svg(AGENT_AVATAR[safeKey] || 'spark'));
    return node;
  }

  // Dossier kabi template-string orqali chizilgan kartalar uchun fallback
  // initialni tayyor SVG avatar'ga aylantiramiz.
  function hydrateAvatars(root = document) {
    if (!root || typeof root.querySelectorAll !== 'function') return;
    for (const node of root.querySelectorAll('[data-agent-avatar]')) {
      if (typeof node.querySelectorAll === 'function' && node.querySelectorAll(':scope > .si').length) continue;
      const key = node.dataset.agentAvatar || node.dataset.agent || '';
      const color = avatarColor(node.dataset.color);
      node.dataset.color = color;
      node.style.setProperty('--avatar-c', color);
      node.replaceChildren(svg(AGENT_AVATAR[key] || 'spark'));
    }
  }

  return { tile, svg, views: VIEWS, tileEl, avatar, hydrateAvatars, agentAvatarGlyph: (key) => AGENT_AVATAR[key] || 'spark', glyphs: Object.keys(GLYPHS), paths: GLYPHS, refresh: scan, iconName: emojiName };
})();
