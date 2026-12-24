import '../dist/index.js';

const NinjaDevtool = window.__NINJA__DEVTOOL__;

NinjaDevtool.pushJson('APP_1', 'foo', { foo: 'bar' });
NinjaDevtool.pushJson('APP_2', 'foo', { foo: 'bar' });
