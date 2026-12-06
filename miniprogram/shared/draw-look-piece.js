// Rotate around the center of the aspect-fit image, as in the collage editor.
module.exports = function drawLookPiece(ctx, image, piece, x, y, width, height) {
  if (!piece.angle && !piece.flipped) {
    ctx.drawImage(image, x, y, width, height);
    return;
  }
  ctx.save();
  ctx.translate(x + width / 2, y + height / 2);
  if (piece.angle) ctx.rotate(piece.angle * Math.PI / 180);
  if (piece.flipped) ctx.scale(-1, 1);
  ctx.drawImage(image, -width / 2, -height / 2, width, height);
  ctx.restore();
};
