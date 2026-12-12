import { VirtualDemoAdapter } from './virtual-demo.js';
import { SamsungTizenAdapter } from './samsung-tizen.js';
import { LgWebOsAdapter } from './lg-webos.js';
import { RokuEcpAdapter } from './roku-ecp.js';
import { SonyBraviaAdapter } from './sony-bravia.js';
import { AndroidTvAdapter } from './android-tv.js';
import { VizioSmartCastAdapter } from './vizio-smartcast.js';
import { PhilipsJointSpaceAdapter } from './philips-jointspace.js';
import { PanasonicVieraAdapter } from './panasonic-viera.js';
import { DlnaUpnpAdapter } from './dlna-upnp.js';
import { IrBridgeAdapter } from './ir-bridge.js';
import { HdmiCecAdapter } from './hdmi-cec.js';

export function createAdapterRegistry({ store }) {
  const instances = [
    new VirtualDemoAdapter(),
    new SamsungTizenAdapter({ store }),
    new LgWebOsAdapter({ store }),
    new RokuEcpAdapter(),
    new SonyBraviaAdapter({ store }),
    new AndroidTvAdapter({ store }),
    new VizioSmartCastAdapter({ store }),
    new PhilipsJointSpaceAdapter(),
    new PanasonicVieraAdapter(),
    new DlnaUpnpAdapter(),
    new IrBridgeAdapter({ store }),
    new HdmiCecAdapter()
  ];

  const byId = new Map(instances.map((adapter) => [adapter.id, adapter]));

  return {
    get(protocol) {
      return byId.get(protocol) || null;
    },
    list() {
      return instances.map((a) => ({ id: a.id, label: a.label }));
    }
  };
}
