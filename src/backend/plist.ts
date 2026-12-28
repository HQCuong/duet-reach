import type { ServiceSpec } from './types.js';

const XML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

export function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => XML_ENTITIES[char] ?? char);
}

function str(value: string): string {
  return `<string>${escapeXml(value)}</string>`;
}

function key(name: string): string {
  return `<key>${name}</key>`;
}

function array(values: string[]): string[] {
  return ['<array>', ...values.map((v) => `  ${str(v)}`), '</array>'];
}

function dict(entries: Record<string, string>): string[] {
  const body = Object.entries(entries).flatMap(([k, v]) => [
    `  ${key(escapeXml(k))}`,
    `  ${str(v)}`,
  ]);
  return ['<dict>', ...body, '</dict>'];
}

export function renderPlist(spec: ServiceSpec, throttle = 30): string {
  const body = [
    key('Label'),
    str(spec.label),
    key('ProgramArguments'),
    ...array(spec.argv),
    key('WorkingDirectory'),
    str(spec.cwd),
    key('EnvironmentVariables'),
    ...dict(spec.env),
    key('RunAtLoad'),
    '<true/>',
    ...(spec.everySeconds === undefined
      ? [key('KeepAlive'), '<true/>', key('ThrottleInterval'), `<integer>${throttle}</integer>`]
      : [key('StartInterval'), `<integer>${spec.everySeconds}</integer>`]),
    key('StandardOutPath'),
    str(spec.logPath),
    key('StandardErrorPath'),
    str(spec.logPath),
  ];
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    ...body.map((line) => `  ${line}`),
    '</dict>',
    '</plist>',
    '',
  ].join('\n');
}
