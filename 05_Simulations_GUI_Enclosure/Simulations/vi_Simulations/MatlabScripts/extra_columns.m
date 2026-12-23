function X = extra_columns(G, rowOP, inj, A0)
%EXTRA_COLUMNS  Right-hand sides for separate noise sources (one column each).
%   Rows of inj.Iab = [a b i] inject current i into node a and out of node b.
%   inj.en_unit = 1 adds a column for a unit differential FDA input voltage.
n = size(G,1); X = zeros(n,0);
if isfield(inj,'Iab') && ~isempty(inj.Iab)
    t = inj.Iab; X = zeros(n, size(t,1));
    for r = 1:size(t,1)
        if t(r,1) > 0, X(t(r,1), r) = X(t(r,1), r) + t(r,3); end
        if t(r,2) > 0, X(t(r,2), r) = X(t(r,2), r) - t(r,3); end
    end
end
if isfield(inj,'en_unit') && inj.en_unit
    e = zeros(n,1); e(rowOP) = -A0; X = [X e];
end
end
