function s = rw_ohm(r)
if r >= 1e6, s = sprintf('%gM', r / 1e6); elseif r >= 1e3, s = sprintf('%gk', r / 1e3); else, s = sprintf('%g', r); end
end
