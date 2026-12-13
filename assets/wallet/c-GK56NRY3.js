import"./c-TULUW3E2.js";import"./c-QXOJR7QV.js";import"./c-VNIOMVW6.js";import"./c-AFGKFHDQ.js";import"./c-ZRIWPP7C.js";import"./c-SNROTHRA.js";import"./c-EHOE6MEQ.js";import{B as a,L as p,s as c,v as m}from"./c-4NOAZ6O6.js";import"./c-DAPVVZAN.js";import"./c-BLX4OB5V.js";import"./c-RUQAX36W.js";import"./c-LR2F7KY4.js";import"./c-CBPYAHJU.js";import"./c-XPGEBYCD.js";import"./c-23F4MING.js";import"./c-GNHNNVFY.js";import"./c-GX5B4PNR.js";var w=c`
  :host > wui-flex:first-child {
    height: 500px;
    overflow-y: auto;
    overflow-x: hidden;
    scrollbar-width: none;
  }

  :host > wui-flex:first-child::-webkit-scrollbar {
    display: none;
  }
`;var u=function(o,e,i,r){var l=arguments.length,t=l<3?e:r===null?r=Object.getOwnPropertyDescriptor(e,i):r,n;if(typeof Reflect=="object"&&typeof Reflect.decorate=="function")t=Reflect.decorate(o,e,i,r);else for(var f=o.length-1;f>=0;f--)(n=o[f])&&(t=(l<3?n(t):l>3?n(e,i,t):n(e,i))||t);return l>3&&t&&Object.defineProperty(e,i,t),t},s=class extends a{render(){return m`
      <wui-flex flexDirection="column" .padding=${["0","3","3","3"]} gap="3">
        <w3m-activity-list page="activity"></w3m-activity-list>
      </wui-flex>
    `}};s.styles=w;s=u([p("w3m-transactions-view")],s);export{s as W3mTransactionsView};
