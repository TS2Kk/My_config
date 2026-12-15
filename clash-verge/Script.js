// Global DNS enforcement for all profiles (replaces Verge's per-profile GUI DNS override
// so subscription updates never silently revert DNS to plaintext or drop fake-ip-filter).
function main(config, profileName) {
  const dns = config.dns || (config.dns = {});
  dns.enable = true;
  dns["use-hosts"] = true;
  dns.listen = "127.0.0.1:53";
  dns.ipv6 = false;
  dns["enhanced-mode"] = "fake-ip";
  dns["fake-ip-range"] = "198.18.0.1/16";
  dns["fake-ip-filter"] = [
    "+.lan",
    "+.local",
    "+.localdomain",
    "+.localhost",
    "+.home.arpa",
    "+.example",
    "+.invalid",
    "+.test",
    "+.msftconnecttest.com",
    "+.msftncsi.com",
    "localhost.ptlogin2.qq.com",
    "time.*.com",
    "time1.*.com",
    "time.*.gov",
    "time.*.edu.cn",
    "ntp.*.com",
    "ntp1.*.com",
    "time.*.apple.com",
    "*.time.edu.cn",
    "*.ntp.org.cn",
    "+.pool.ntp.org",
    "time1.cloud.tencent.com",
    "+.stun.*.*",
    "+.stun.*.*.*",
    "+.stun.*.*.*.*",
    "+.stun.*.*.*.*.*",
    "+.n.n.srv.nintendo.net",
    "+.s.npln.srv.nintendo.net",
    "+.u.npln.srv.nintendo.net",
    "xbox.*.microsoft.com",
    "xbox.*.*.microsoft.com",
    "*.xboxlive.com",
    "*.*.xboxlive.com",
    "*.ipv6.microsoft.com",
    "teredo.*.*",
    "teredo.*.*.*",
    "lens.l.google.com",
    "*.mcdn.bilivideo.cn"
  ];
  dns["default-nameserver"] = [
    "https://223.5.5.5/dns-query",
    "https://1.12.12.12/dns-query",
    "tls://223.5.5.5"
  ];
  dns.nameserver = [
    "https://1.1.1.1/dns-query#RULES",
    "https://8.8.8.8/dns-query#RULES"
  ];

  // Preserve subscription-provided encrypted DNS policies for proxy server domains
  // (e.g. airport GeoDNS DoH for domestic relay entry scheduling) by moving them into
  // proxy-server-nameserver-policy with #DIRECT so proxy-server-nameserver does not bypass them.
  const proxyHosts = new Set(
    (config.proxies || [])
      .map(p => p && typeof p.server === "string" ? p.server.trim().toLowerCase() : "")
      .filter(s => s && !/^(\d+\.){3}\d+$/.test(s) && !s.includes(":"))
  );
  const matchesProxyHost = pattern => {
    for (const raw of String(pattern).split(",")) {
      const p = raw.trim().toLowerCase();
      if (!p || p.startsWith("geosite:") || p.startsWith("rule-set:")) continue;
      for (const host of proxyHosts) {
        if (p.startsWith("+.")) {
          const base = p.slice(2);
          if (host === base || host.endsWith("." + base)) return true;
        } else if (p.startsWith("*.")) {
          if (host.endsWith("." + p.slice(2))) return true;
        } else if (p.startsWith(".")) {
          if (host.endsWith(p)) return true;
        } else if (host === p) {
          return true;
        }
      }
    }
    return false;
  };
  const toDirectEncrypted = val => {
    const list = Array.isArray(val) ? val : typeof val === "string" ? [val] : [];
    return list
      .filter(s => typeof s === "string" && /^(https|tls|quic|h3):\/\//i.test(s.trim()))
      .map(s => {
        const u = s.trim();
        return u.includes("#") ? u : u + "#DIRECT";
      });
  };

  const nameserverPolicy = Object.assign({}, dns["nameserver-policy"]);
  const proxyPolicy = {};
  for (const source of [dns["proxy-server-nameserver-policy"], dns["nameserver-policy"]]) {
    if (!source || typeof source !== "object") continue;
    for (const [key, val] of Object.entries(source)) {
      if (!matchesProxyHost(key)) continue;
      const servers = toDirectEncrypted(val);
      if (servers.length) {
        proxyPolicy[key] = servers;
      }
      delete nameserverPolicy[key];
    }
  }
  nameserverPolicy["geosite:cn"] = [
    "https://223.5.5.5/dns-query#DIRECT",
    "https://1.12.12.12/dns-query#DIRECT"
  ];
  dns["nameserver-policy"] = nameserverPolicy;

  dns["proxy-server-nameserver"] = [
    "https://223.5.5.5/dns-query",
    "https://1.12.12.12/dns-query",
    "https://dns.alidns.com/dns-query",
    "https://doh.pub/dns-query"
  ];
  if (Object.keys(proxyPolicy).length > 0) {
    dns["proxy-server-nameserver-policy"] = proxyPolicy;
  } else {
    delete dns["proxy-server-nameserver-policy"];
  }

  dns["direct-nameserver"] = ["https://223.5.5.5/dns-query#DIRECT"];
  delete dns.fallback;
  delete dns["fallback-filter"];
  dns["respect-rules"] = true;
  dns["prefer-h3"] = false;

  // Ensure overseas DoH servers (1.1.1.1 / 8.8.8.8) always route via the main proxy group
  // even if a profile's MATCH catch-all group is switched to DIRECT.
  const groups = Array.isArray(config["proxy-groups"]) ? config["proxy-groups"] : [];
  const groupByName = new Map(groups.map(g => [g.name, g]));
  const proxyNames = new Set((config.proxies || []).map(p => p && p.name).filter(Boolean));
  const directRe = /^(DIRECT|REJECT|直连|直接连接|不代理|❌不代理)$/;
  const rules = Array.isArray(config.rules) ? config.rules : (config.rules = []);
  const matchRule = rules.find(r => typeof r === "string" && r.startsWith("MATCH,"));
  const matchTarget = matchRule && matchRule.split(",")[1];
  let mainGroup = matchTarget;
  const matchObj = groupByName.get(matchTarget);
  if (matchObj && Array.isArray(matchObj.proxies) && !matchObj.proxies.some(n => proxyNames.has(n))) {
    const unwrapped = matchObj.proxies.find(n => groupByName.has(n) && !directRe.test(n));
    if (unwrapped) mainGroup = unwrapped;
  }
  if (mainGroup && groupByName.has(mainGroup)) {
    const toPrepend = [];
    for (const cidr of ["1.1.1.1/32", "8.8.8.8/32"]) {
      const prefix = "IP-CIDR," + cidr + ",";
      if (!rules.some(r => typeof r === "string" && r.startsWith(prefix))) {
        toPrepend.push(prefix + mainGroup + ",no-resolve");
      }
    }
    if (toPrepend.length) {
      config.rules = toPrepend.concat(rules);
    }
  }

  return config;
}
