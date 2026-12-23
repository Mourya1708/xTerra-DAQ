function h = rw_hash(txt)
b = double(uint8(txt(:)'));
if exist('OCTAVE_VERSION', 'builtin')
    h = hash('md5', char(uint8(b)));
    return;
end
if usejava('jvm')
    md = java.security.MessageDigest.getInstance('MD5');
    d = typecast(md.digest(uint8(b)), 'uint8');
    h = lower(reshape(dec2hex(d, 2)', 1, []));
    return;
end
p    = [2147483647 2147483629 2147483587 2147483579];
base = [257 263 269 271];
hv = [1 7 13 17] + numel(b);
for k = 1:numel(b)
    hv = mod(hv .* base + b(k) + 1, p);
end
h = lower(reshape(dec2hex(hv, 8)', 1, []));
end
