function G = mna_stamp(G, a, b, Y)
%MNA_STAMP  Add admittance Y between nodes a and b (0 = ground) to matrix G.
if a > 0, G(a,a) = G(a,a) + Y; end
if b > 0, G(b,b) = G(b,b) + Y; end
if a > 0 && b > 0, G(a,b) = G(a,b) - Y; G(b,a) = G(b,a) - Y; end
end
