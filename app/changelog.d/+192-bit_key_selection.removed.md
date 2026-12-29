🔥 Removed option to select 192-bit keys on the "operation settings" page
- 192-bit keys are not supported by WebCrypto, and so they have to use the native JS implementation, which is slower. Thus we remove the option to explicitly select that key strength
- However, servers may still send messages encrypted using 192-bit keys, and therefore we can't outright remove support for them
