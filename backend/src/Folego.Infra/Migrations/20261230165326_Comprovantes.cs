using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Folego.Infra.Migrations
{
    /// <inheritdoc />
    public partial class Comprovantes : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "comprovante_id",
                table: "compras",
                type: "char(36)",
                nullable: true,
                collation: "ascii_general_ci");

            migrationBuilder.CreateTable(
                name: "comprovantes",
                columns: table => new
                {
                    id = table.Column<Guid>(type: "char(36)", nullable: false, collation: "ascii_general_ci"),
                    usuario_id = table.Column<Guid>(type: "char(36)", nullable: false, collation: "ascii_general_ci"),
                    criado_em = table.Column<DateTime>(type: "datetime(6)", nullable: false),
                    imagem = table.Column<byte[]>(type: "mediumblob", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_comprovantes", x => x.id);
                    table.ForeignKey(
                        name: "FK_comprovantes_usuarios_usuario_id",
                        column: x => x.usuario_id,
                        principalTable: "usuarios",
                        principalColumn: "id",
                        onDelete: ReferentialAction.Cascade);
                })
                .Annotation("MySql:CharSet", "utf8mb4");

            migrationBuilder.CreateIndex(
                name: "IX_comprovantes_usuario_id",
                table: "comprovantes",
                column: "usuario_id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "comprovantes");

            migrationBuilder.DropColumn(
                name: "comprovante_id",
                table: "compras");
        }
    }
}
